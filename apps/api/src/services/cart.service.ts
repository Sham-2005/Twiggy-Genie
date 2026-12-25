import type { PrismaClient } from '@twiggy/database';
import { HTTP_STATUS, type CartDto, type CartItemDto } from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../commerce/availability.js';
import { rupeesToPaise } from '../commerce/pricing.js';
import { HttpError } from '../middleware/error-handler.js';

const MAX_ITEM_QUANTITY = 50;

function emptyCartDto(cartId: string, updatedAt: Date): CartDto {
  return {
    id: cartId,
    restaurantId: null,
    restaurantName: null,
    restaurantCity: null,
    restaurantIsOpen: null,
    items: [],
    itemCount: 0,
    subtotalPaise: 0,
    currency: 'INR',
    updatedAt: updatedAt.toISOString(),
  };
}

const cartInclude = {
  restaurant: {
    select: {
      id: true,
      name: true,
      city: true,
      isOpen: true,
      hours: {
        orderBy: { dayOfWeek: 'asc' as const },
        select: {
          dayOfWeek: true,
          openTime: true,
          closeTime: true,
          closesNextDay: true,
          isClosed: true,
        },
      },
    },
  },
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      dish: {
        select: {
          id: true,
          name: true,
          price: true,
          isAvailable: true,
          vegType: true,
          jainFriendly: true,
          allergens: {
            select: { allergy: { select: { code: true, label: true } } },
          },
        },
      },
    },
  },
} as const;

export class CartService {
  constructor(private readonly prisma: PrismaClient) {}

  private async ensureActiveCart(userId: string) {
    const existing = await this.prisma.cart.findFirst({
      where: { userId, status: 'ACTIVE' },
      select: { id: true, restaurantId: true },
    });
    if (existing) return existing;

    try {
      return await this.prisma.cart.create({
        data: { userId, status: 'ACTIVE' },
        select: { id: true, restaurantId: true },
      });
    } catch {
      // Concurrent creation race: partial unique index ensures exactly one ACTIVE cart.
      const winner = await this.prisma.cart.findFirst({
        where: { userId, status: 'ACTIVE' },
        select: { id: true, restaurantId: true },
      });
      if (!winner) throw new Error('Unable to initialize active cart.');
      return winner;
    }
  }

  private async invalidatePendingConfirmations(cartId: string): Promise<void> {
    await this.prisma.checkoutConfirmation.updateMany({
      where: { cartId, status: 'PENDING' },
      data: { status: 'REJECTED' },
    });
  }

  async getCart(userId: string, now: Date = new Date()): Promise<CartDto> {
    const cart = await this.prisma.cart.findFirst({
      where: { userId, status: 'ACTIVE' },
      include: cartInclude,
    });
    if (!cart) {
      const created = await this.ensureActiveCart(userId);
      return emptyCartDto(created.id, new Date());
    }

    const restaurantOpen = cart.restaurant
      ? evaluateRestaurantAvailability(
          cart.restaurant.id,
          cart.restaurant.isOpen,
          cart.restaurant.hours,
          now,
        ).isOpen
      : null;

    const items: CartItemDto[] = cart.items.map((item) => {
      // Always calculate using authoritative database dish price.
      const unitPricePaise = rupeesToPaise(item.dish.price);
      const lineTotalPaise = unitPricePaise * item.quantity;
      return {
        id: item.id,
        dishId: item.dish.id,
        dishName: item.dish.name,
        quantity: item.quantity,
        unitPricePaise,
        lineTotalPaise,
        isAvailable: item.dish.isAvailable,
        isOrderable: item.dish.isAvailable && Boolean(restaurantOpen),
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        allergens: item.dish.allergens
          .map((a) => ({ code: a.allergy.code, label: a.allergy.label }))
          .sort((a, b) => a.code.localeCompare(b.code)),
        notes: item.notes,
      };
    });

    const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
    const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

    return {
      id: cart.id,
      restaurantId: cart.restaurantId,
      restaurantName: cart.restaurant?.name ?? null,
      restaurantCity: cart.restaurant?.city ?? null,
      restaurantIsOpen: restaurantOpen,
      items,
      itemCount,
      subtotalPaise,
      currency: 'INR',
      updatedAt: cart.updatedAt.toISOString(),
    };
  }

  async addItem(
    userId: string,
    input: { dishId: string; quantity: number; notes?: string | null; replaceCart?: boolean },
    now: Date = new Date(),
  ): Promise<CartDto> {
    if (
      !Number.isInteger(input.quantity) ||
      input.quantity < 1 ||
      input.quantity > MAX_ITEM_QUANTITY
    ) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_QUANTITY',
        `Quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}.`,
      );
    }

    const dish = await this.prisma.dish.findUnique({
      where: { id: input.dishId },
      select: {
        id: true,
        restaurantId: true,
        price: true,
        isAvailable: true,
        restaurant: {
          select: {
            id: true,
            isOpen: true,
            hours: {
              select: {
                dayOfWeek: true,
                openTime: true,
                closeTime: true,
                closesNextDay: true,
                isClosed: true,
              },
            },
          },
        },
      },
    });
    if (!dish) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    if (!dish.isAvailable) {
      throw new HttpError(409, 'DISH_UNAVAILABLE', 'This dish is currently unavailable.');
    }
    const restAvail = evaluateRestaurantAvailability(
      dish.restaurant.id,
      dish.restaurant.isOpen,
      dish.restaurant.hours,
      now,
    );
    if (!restAvail.isOpen) {
      throw new HttpError(
        409,
        'RESTAURANT_CLOSED',
        'This restaurant is currently closed and cannot accept items.',
        { reason: restAvail.reason },
      );
    }

    const cart = await this.ensureActiveCart(userId);

    await this.prisma.$transaction(
      async (tx) => {
        const currentCount = await tx.cartItem.count({ where: { cartId: cart.id } });
        if (cart.restaurantId && cart.restaurantId !== dish.restaurantId && currentCount > 0) {
          if (!input.replaceCart) {
            throw new HttpError(
              409,
              'CART_RESTAURANT_CONFLICT',
              'Your cart contains items from another restaurant. Confirm cart replacement to switch restaurants.',
              {
                currentRestaurantId: cart.restaurantId,
                requestedRestaurantId: dish.restaurantId,
                requiresConfirmation: true,
              },
            );
          }
          await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
          await tx.cart.update({
            where: { id: cart.id },
            data: { restaurantId: dish.restaurantId },
          });
        } else if (cart.restaurantId !== dish.restaurantId) {
          await tx.cart.update({
            where: { id: cart.id },
            data: { restaurantId: dish.restaurantId },
          });
        }

        const existingItem = await tx.cartItem.findUnique({
          where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
          select: { id: true, quantity: true },
        });

        if (existingItem) {
          const nextQty = Math.min(MAX_ITEM_QUANTITY, existingItem.quantity + input.quantity);
          await tx.cartItem.update({
            where: { id: existingItem.id },
            data: {
              quantity: nextQty,
              unitPrice: dish.price,
              ...(input.notes !== undefined ? { notes: input.notes } : {}),
            },
          });
        } else {
          await tx.cartItem.create({
            data: {
              cartId: cart.id,
              dishId: dish.id,
              quantity: input.quantity,
              unitPrice: dish.price,
              notes: input.notes ?? null,
            },
          });
        }

        await tx.checkoutConfirmation.updateMany({
          where: { cartId: cart.id, status: 'PENDING' },
          data: { status: 'REJECTED' },
        });
      },
      { timeout: 20_000, maxWait: 10_000 },
    );

    return this.getCart(userId, now);
  }

  async updateItem(
    userId: string,
    itemId: string,
    input: { quantity: number; notes?: string | null },
    now: Date = new Date(),
  ): Promise<CartDto> {
    if (
      !Number.isInteger(input.quantity) ||
      input.quantity < 0 ||
      input.quantity > MAX_ITEM_QUANTITY
    ) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_QUANTITY',
        `Quantity must be an integer between 0 and ${MAX_ITEM_QUANTITY}.`,
      );
    }

    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart: { userId, status: 'ACTIVE' } },
      select: {
        id: true,
        cartId: true,
        dish: { select: { price: true, isAvailable: true } },
      },
    });
    if (!item) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
    }

    await this.prisma.$transaction(async (tx) => {
      if (input.quantity === 0) {
        await tx.cartItem.delete({ where: { id: item.id } });
        const remaining = await tx.cartItem.count({ where: { cartId: item.cartId } });
        if (remaining === 0) {
          await tx.cart.update({
            where: { id: item.cartId },
            data: { restaurantId: null },
          });
        }
      } else {
        if (!item.dish.isAvailable) {
          throw new HttpError(409, 'DISH_UNAVAILABLE', 'This dish is currently unavailable.');
        }
        await tx.cartItem.update({
          where: { id: item.id },
          data: {
            quantity: input.quantity,
            unitPrice: item.dish.price,
            ...(input.notes !== undefined ? { notes: input.notes } : {}),
          },
        });
      }

      await tx.checkoutConfirmation.updateMany({
        where: { cartId: item.cartId, status: 'PENDING' },
        data: { status: 'REJECTED' },
      });
    });

    return this.getCart(userId, now);
  }

  async removeItem(userId: string, itemId: string, now: Date = new Date()): Promise<CartDto> {
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart: { userId, status: 'ACTIVE' } },
      select: { id: true, cartId: true },
    });
    if (!item) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.delete({ where: { id: item.id } });
      const remaining = await tx.cartItem.count({ where: { cartId: item.cartId } });
      if (remaining === 0) {
        await tx.cart.update({
          where: { id: item.cartId },
          data: { restaurantId: null },
        });
      }
      await tx.checkoutConfirmation.updateMany({
        where: { cartId: item.cartId, status: 'PENDING' },
        data: { status: 'REJECTED' },
      });
    });

    return this.getCart(userId, now);
  }

  async clearCart(userId: string): Promise<CartDto> {
    const cart = await this.prisma.cart.findFirst({
      where: { userId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!cart) {
      const created = await this.ensureActiveCart(userId);
      return emptyCartDto(created.id, new Date());
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: null },
      });
      await tx.checkoutConfirmation.updateMany({
        where: { cartId: cart.id, status: 'PENDING' },
        data: { status: 'REJECTED' },
      });
    });
    await this.invalidatePendingConfirmations(cart.id);

    return this.getCart(userId);
  }
}
