const { body, validationResult } = require("express-validator");

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      errors: errors.array(),
    });
  }
  next();
};

const registerValidation = [
  body("name").trim().notEmpty().withMessage("Name is required"),
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("Valid email is required"),
  body("password")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters"),
  body("phone").notEmpty().withMessage("Phone number is required"),
  body("role")
    .optional()
    .isIn(["customer", "agent", "admin"])
    .withMessage("Invalid role"),
  validate,
];

const loginValidation = [
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("Valid email is required"),
  body("password").notEmpty().withMessage("Password is required"),
  validate,
];

const parcelValidation = [
  body("pickupAddress.street")
    .notEmpty()
    .withMessage("Pickup street is required"),
  body("pickupAddress.city").notEmpty().withMessage("Pickup city is required"),
  body("pickupAddress.country")
    .notEmpty()
    .withMessage("Pickup country is required"),
  body("pickupAddress.postalCode")
    .notEmpty()
    .withMessage("Pickup postal code is required"),
  body("pickupAddress.coordinates")
    .isArray({ min: 2, max: 2 })
    .withMessage("Valid coordinates are required"),

  body("deliveryAddress.street")
    .notEmpty()
    .withMessage("Delivery street is required"),
  body("deliveryAddress.city")
    .notEmpty()
    .withMessage("Delivery city is required"),
  body("deliveryAddress.country")
    .notEmpty()
    .withMessage("Delivery country is required"),
  body("deliveryAddress.postalCode")
    .notEmpty()
    .withMessage("Delivery postal code is required"),
  body("deliveryAddress.coordinates")
    .isArray({ min: 2, max: 2 })
    .withMessage("Valid coordinates are required"),

  body("parcelDetails.weight")
    .isFloat({ min: 0.1 })
    .withMessage("Weight must be at least 0.1kg"),
  body("payment.amount")
    .isFloat({ min: 0 })
    .withMessage("Amount must be positive"),
  body("payment.method")
    .isIn(["cod", "prepaid"])
    .withMessage("Invalid payment method"),
  validate,
];

const statusUpdateValidation = [
  body("status")
    .isIn([
      "assigned",
      "picked_up",
      "in_transit",
      "out_for_delivery",
      "delivered",
      "failed",
      "cancelled",
      "returned",
    ])
    .withMessage("Invalid status"),
  body("notes").optional().isString(),
  body("location.coordinates").optional().isArray({ min: 2, max: 2 }),
  validate,
];

module.exports = {
  validate,
  registerValidation,
  loginValidation,
  parcelValidation,
  statusUpdateValidation,
};
