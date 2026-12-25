import {
  HTTP_STATUS,
  type DishDto,
  type FoodCategoryDto,
  type RestaurantDetailDto,
  type RestaurantHourDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  AdminCommerceRepository,
  CreateCategoryInput,
  CreateDishInput,
  CreateRestaurantInput,
  UpdateCategoryInput,
  UpdateDishInput,
  UpdateRestaurantInput,
} from '../repositories/commerce-contracts.js';
import type { AuditRepository, RequestMeta } from '../repositories/contracts.js';

export class AdminCommerceService {
  constructor(
    private readonly adminRepo: AdminCommerceRepository,
    private readonly auditRepo: AuditRepository,
  ) {}

  async createRestaurant(
    actorUserId: string,
    input: CreateRestaurantInput,
    meta: RequestMeta,
  ): Promise<RestaurantDetailDto> {
    const created = await this.adminRepo.createRestaurant(input);
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_RESTAURANT_CREATED',
      entityType: 'Restaurant',
      entityId: created.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { name: created.name, city: created.city },
    });
    return created;
  }

  async updateRestaurant(
    actorUserId: string,
    restaurantId: string,
    input: UpdateRestaurantInput,
    meta: RequestMeta,
  ): Promise<RestaurantDetailDto> {
    const updated = await this.adminRepo.updateRestaurant(restaurantId, input);
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_RESTAURANT_UPDATED',
      entityType: 'Restaurant',
      entityId: restaurantId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { updatedFields: Object.keys(input) },
    });
    return updated;
  }

  async updateRestaurantAvailability(
    actorUserId: string,
    restaurantId: string,
    isOpen: boolean,
    hours: RestaurantHourDto[] | undefined,
    meta: RequestMeta,
  ): Promise<RestaurantDetailDto> {
    const updated = await this.adminRepo.updateRestaurantAvailability(restaurantId, isOpen, hours);
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_RESTAURANT_AVAILABILITY_UPDATED',
      entityType: 'Restaurant',
      entityId: restaurantId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { isOpen, hoursUpdated: Boolean(hours?.length) },
    });
    return updated;
  }

  async createDish(
    actorUserId: string,
    input: CreateDishInput,
    meta: RequestMeta,
  ): Promise<DishDto> {
    const created = await this.adminRepo.createDish(input);
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_DISH_CREATED',
      entityType: 'Dish',
      entityId: created.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { restaurantId: created.restaurantId, price: created.price },
    });
    return created;
  }

  async updateDish(
    actorUserId: string,
    dishId: string,
    input: UpdateDishInput,
    meta: RequestMeta,
  ): Promise<DishDto> {
    const updated = await this.adminRepo.updateDish(dishId, input);
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_DISH_UPDATED',
      entityType: 'Dish',
      entityId: dishId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { updatedFields: Object.keys(input) },
    });
    return updated;
  }

  async updateDishPrice(
    actorUserId: string,
    dishId: string,
    price: number,
    meta: RequestMeta,
  ): Promise<DishDto> {
    const updated = await this.adminRepo.updateDish(dishId, { price });
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_DISH_PRICE_UPDATED',
      entityType: 'Dish',
      entityId: dishId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { price },
    });
    return updated;
  }

  async updateDishAvailability(
    actorUserId: string,
    dishId: string,
    isAvailable: boolean,
    meta: RequestMeta,
  ): Promise<DishDto> {
    const updated = await this.adminRepo.updateDish(dishId, { isAvailable });
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_DISH_AVAILABILITY_UPDATED',
      entityType: 'Dish',
      entityId: dishId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { isAvailable },
    });
    return updated;
  }

  async createCategory(
    actorUserId: string,
    input: CreateCategoryInput,
    meta: RequestMeta,
  ): Promise<FoodCategoryDto> {
    const created = await this.adminRepo.createCategory(input);
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_CATEGORY_CREATED',
      entityType: 'FoodCategory',
      entityId: created.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { slug: created.slug },
    });
    return created;
  }

  async updateCategory(
    actorUserId: string,
    categoryId: string,
    input: UpdateCategoryInput,
    meta: RequestMeta,
  ): Promise<FoodCategoryDto> {
    const updated = await this.adminRepo.updateCategory(categoryId, input);
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'CATEGORY_NOT_FOUND', 'Category not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_CATEGORY_UPDATED',
      entityType: 'FoodCategory',
      entityId: categoryId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { updatedFields: Object.keys(input) },
    });
    return updated;
  }

  async deleteCategory(actorUserId: string, categoryId: string, meta: RequestMeta): Promise<void> {
    const deleted = await this.adminRepo.deleteCategory(categoryId);
    if (!deleted) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'CATEGORY_NOT_FOUND', 'Category not found.');
    }
    await this.auditRepo.record({
      actorUserId,
      action: 'ADMIN_CATEGORY_DELETED',
      entityType: 'FoodCategory',
      entityId: categoryId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });
  }
}
