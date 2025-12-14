const express = require("express");
const router = express.Router();
const adminController = require("../controllers/adminController");
const { auth, roleMiddleware } = require("../middleware/auth");

// All routes require admin role
router.use(auth, roleMiddleware("admin"));

// Dashboard
router.get("/dashboard", adminController.getDashboardStats);

// User management
router.get("/users", adminController.getAllUsers);
router.put("/users/:userId/status", adminController.updateUserStatus);

// Reports
router.post("/reports", adminController.generateReport);
router.get("/reports", adminController.generateReport);

router.get("/analytics", adminController.getDashboardStats);

module.exports = router;
