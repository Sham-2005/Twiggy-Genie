import { PrismaClient } from '@prisma/client';

export { PrismaClient, Prisma } from '@prisma/client';
export type {
  User,
  UserProfile,
  Address,
  DietaryPreference,
  Allergy,
  UserDietaryPreference,
  UserAllergy,
  RefreshToken,
  Restaurant,
  RestaurantHour,
  FoodCategory,
  Dish,
  DishIngredient,
  DishAllergen,
  Cart,
  CartItem,
  Order,
  OrderItem,
  OrderStatusHistory,
  OrderConfirmation,
  Conversation,
  Message,
  GroupOrder,
  GroupOrderMember,
  AuditLog,
  UserRole,
  AllergySeverity,
  VegType,
  CartStatus,
  OrderStatus,
  ConfirmationStatus,
  MessageRole,
  GroupOrderStatus,
  GroupMemberRole,
} from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

/**
 * Returns a shared PrismaClient singleton for the current process.
 * Does not log query parameters or connection credentials.
 */
export function getPrismaClient(): PrismaClient {
  globalForPrisma.prisma ??= new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
  return globalForPrisma.prisma;
}

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.prisma) {
    await globalForPrisma.prisma.$disconnect();
    delete globalForPrisma.prisma;
  }
}
