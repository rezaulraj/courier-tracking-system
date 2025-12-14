const jwt = require("jsonwebtoken");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const { logger } = require("../middleware/errorHandler");

class AuthController {
  async register(req, res) {
    try {
      const { name, email, password, phone, role, address } = req.body;

      console.log("register data ", req.body);

      // Check if user exists
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: "User already exists",
        });
      }

      // Hash the password before creating user
      const hashedPassword = await User.hashPassword(password);

      // Create user
      const user = await User.create({
        name,
        email,
        password: hashedPassword,
        phone,
        role: role || "customer",
        address,
      });

      // Generate token
      const token = jwt.sign(
        { userId: user._id, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRE }
      );

      // Log registration
      try {
        await AuditLog.create({
          action: "create",
          user: user._id,
          entityType: "user",
          entityId: user._id,
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
        });
      } catch (auditError) {
        console.log("Audit log failed (non-critical):", auditError.message);
      }

      res.status(201).json({
        success: true,
        message: "Registration successful",
        data: {
          user: {
            _id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            phone: user.phone,
          },
          token,
        },
      });
    } catch (error) {
      logger.error("Registration error:", {
        error: error.message,
        stack: error.stack,
      });
      res.status(500).json({
        success: false,
        message: "Registration failed",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  }

  async login(req, res) {
    try {
      const { email, password } = req.body;

      // Find user
      const user = await User.findOne({ email });
      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Invalid credentials",
        });
      }

      // Check password
      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          message: "Invalid credentials",
        });
      }

      // Check if user is active
      if (!user.isActive) {
        return res.status(401).json({
          success: false,
          message: "Account is deactivated",
        });
      }

      // Generate token
      const token = jwt.sign(
        { userId: user._id, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRE }
      );

      // Log login
      try {
        await AuditLog.create({
          action: "login",
          user: user._id,
          entityType: "user",
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
        });
      } catch (auditError) {
        console.log("Audit log failed (non-critical):", auditError.message);
      }

      res.json({
        success: true,
        message: "Login successful",
        data: {
          user: {
            _id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            phone: user.phone,
            ...(user.role === "agent" && {
              agentInfo: user.agentInfo,
            }),
          },
          token,
        },
      });
    } catch (error) {
      logger.error("Login error:", error);
      res.status(500).json({
        success: false,
        message: "Login failed",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  }

  async getProfile(req, res) {
    try {
      res.json({
        success: true,
        data: req.user,
      });
    } catch (error) {
      logger.error("Get profile error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch profile",
      });
    }
  }

  async updateProfile(req, res) {
    try {
      const updates = req.body;
      const allowedUpdates = ["name", "phone", "address"];

      // Filter allowed updates
      Object.keys(updates).forEach((key) => {
        if (allowedUpdates.includes(key)) {
          req.user[key] = updates[key];
        }
      });

      await req.user.save();

      res.json({
        success: true,
        message: "Profile updated successfully",
        data: req.user,
      });
    } catch (error) {
      logger.error("Update profile error:", error);
      res.status(500).json({
        success: false,
        message: "Profile update failed",
      });
    }
  }

  async logout(req, res) {
    try {
      await AuditLog.create({
        action: "logout",
        user: req.user._id,
        entityType: "user",
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      res.json({
        success: true,
        message: "Logged out successfully",
      });
    } catch (error) {
      logger.error("Logout error:", error);
      res.status(500).json({
        success: false,
        message: "Logout failed",
      });
    }
  }
}

module.exports = new AuthController();
