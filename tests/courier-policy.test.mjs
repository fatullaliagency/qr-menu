import test from "node:test";
import assert from "node:assert/strict";
import {
  courierCanAccessRestaurant,
  canAssignCourier,
  canTransitionCourierAssignment,
  isCourierAssignmentActive,
} from "../app/lib/courier-policy.ts";

const restaurantCourier = {
  kind: "RESTAURANT", ownerRestaurantId: "rest-a", allowedRestaurantIds: [], active: true, availability: "AVAILABLE",
};
const platformCourier = {
  kind: "PLATFORM", ownerRestaurantId: null, allowedRestaurantIds: ["rest-a", "rest-c"], active: true, availability: "AVAILABLE",
};

test("restaurant courier is restricted to its own restaurant", () => {
  assert.equal(courierCanAccessRestaurant(restaurantCourier, "rest-a"), true);
  assert.equal(courierCanAccessRestaurant(restaurantCourier, "rest-b"), false);
});

test("platform courier only sees explicitly granted restaurants", () => {
  assert.equal(courierCanAccessRestaurant(platformCourier, "rest-c"), true);
  assert.equal(courierCanAccessRestaurant(platformCourier, "rest-b"), false);
});

test("assignment requires available courier and accepted delivery order", () => {
  const base = { courier: restaurantCourier, restaurantId: "rest-a", fulfillmentType: "DELIVERY", orderStatus: "CONFIRMED", hasActiveAssignment: false };
  assert.equal(canAssignCourier(base), true);
  assert.equal(canAssignCourier({ ...base, fulfillmentType: "PICKUP" }), false);
  assert.equal(canAssignCourier({ ...base, orderStatus: "NEW" }), false);
  assert.equal(canAssignCourier({ ...base, hasActiveAssignment: true }), false);
  assert.equal(canAssignCourier({ ...base, courier: { ...restaurantCourier, availability: "BUSY" } }), false);
});

test("courier assignment transitions follow the delivery lifecycle", () => {
  assert.equal(canTransitionCourierAssignment("ASSIGNED", "ACCEPTED"), true);
  assert.equal(canTransitionCourierAssignment("ACCEPTED", "PICKED_UP"), true);
  assert.equal(canTransitionCourierAssignment("PICKED_UP", "ON_THE_WAY"), true);
  assert.equal(canTransitionCourierAssignment("ON_THE_WAY", "DELIVERED"), true);
  assert.equal(canTransitionCourierAssignment("ASSIGNED", "DELIVERED"), false);
  assert.equal(canTransitionCourierAssignment("DELIVERED", "ACCEPTED"), false);
});

test("completed and cancelled assignments are terminal", () => {
  assert.equal(isCourierAssignmentActive("ASSIGNED"), true);
  assert.equal(isCourierAssignmentActive("DELIVERED"), false);
  assert.equal(isCourierAssignmentActive("CANCELLED"), false);
});
