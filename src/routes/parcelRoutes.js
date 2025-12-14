const express = require("express");
const router = express.Router();
const parcelController = require("../controllers/parcelController");
const { auth, roleMiddleware } = require("../middleware/auth");
const {
  parcelValidation,
  statusUpdateValidation,
} = require("../middleware/validation");

// Public routes
router.get("/track/:trackingNumber", parcelController.trackParcel);

// Customer routes
router.post(
  "/",
  auth,
  roleMiddleware("customer"),
  parcelValidation,
  parcelController.createParcel
);
router.get("/", auth, roleMiddleware("customer"), parcelController.getParcels);
router.get(
  "/:id",
  auth,
  roleMiddleware("customer"),
  parcelController.getParcelById
);
router.put(
  "/:id/cancel",
  auth,
  roleMiddleware("customer"),
  parcelController.cancelParcel
);

// Agent routes
router.get(
  "/agent/assigned",
  auth,
  roleMiddleware("agent"),
  parcelController.getParcels
);
router.get(
  "/agent/route",
  auth,
  roleMiddleware("agent"),
  parcelController.getDeliveryRoute
);
router.put(
  "/:id/status",
  auth,
  roleMiddleware("agent"),
  statusUpdateValidation,
  parcelController.updateParcelStatus
);
router.post(
  "/scan",
  auth,
  roleMiddleware("agent"),
  parcelController.scanBarcode
);

// Admin routes
router.get(
  "/admin/all",
  auth,
  roleMiddleware("admin"),
  parcelController.getAllParcels
);
router.post(
  "/admin/assign",
  auth,
  roleMiddleware("admin"),
  parcelController.assignAgent
);

module.exports = router;
