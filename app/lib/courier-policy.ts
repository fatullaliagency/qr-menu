export type CourierKind = "RESTAURANT" | "PLATFORM";
export type CourierAvailability = "AVAILABLE" | "BUSY" | "OFFLINE" | "SUSPENDED";
export type CourierAssignmentStatus =
  | "ASSIGNED"
  | "ACCEPTED"
  | "PICKED_UP"
  | "ON_THE_WAY"
  | "DELIVERED"
  | "CANCELLED";

export type CourierAccess = {
  kind: CourierKind;
  ownerRestaurantId: string | null;
  allowedRestaurantIds: readonly string[];
  active: boolean;
};

export function courierCanAccessRestaurant(courier: CourierAccess, restaurantId: string): boolean {
  if (!courier.active || !restaurantId) return false;
  if (courier.kind === "RESTAURANT") return courier.ownerRestaurantId === restaurantId;
  return courier.ownerRestaurantId === null && courier.allowedRestaurantIds.includes(restaurantId);
}

export function canAssignCourier(input: {
  courier: CourierAccess & { availability: CourierAvailability };
  restaurantId: string;
  fulfillmentType: string;
  orderStatus: string;
  hasActiveAssignment: boolean;
}): boolean {
  return input.fulfillmentType === "DELIVERY"
    && (input.orderStatus === "CONFIRMED" || input.orderStatus === "PREPARING")
    && input.courier.availability === "AVAILABLE"
    && !input.hasActiveAssignment
    && courierCanAccessRestaurant(input.courier, input.restaurantId);
}

const NEXT_ASSIGNMENT_STATUSES: Record<CourierAssignmentStatus, readonly CourierAssignmentStatus[]> = {
  ASSIGNED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PICKED_UP", "CANCELLED"],
  PICKED_UP: ["ON_THE_WAY", "CANCELLED"],
  ON_THE_WAY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransitionCourierAssignment(current: CourierAssignmentStatus, next: CourierAssignmentStatus): boolean {
  return NEXT_ASSIGNMENT_STATUSES[current]?.includes(next) ?? false;
}

export function isCourierAssignmentActive(status: CourierAssignmentStatus): boolean {
  return status !== "DELIVERED" && status !== "CANCELLED";
}
