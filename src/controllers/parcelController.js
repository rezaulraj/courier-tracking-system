const Parcel = require("../models/Parcel");
const User = require("../models/User");
const DeliveryRoute = require("../models/DeliveryRoute");
const Helpers = require("../utils/helpers");
const emailService = require("../utils/emailService");
// const smsService = require("../utils/smsService");
const mapsService = require("../utils/mapsService");
const AuditLog = require("../models/AuditLog");
const { logger } = require("../middleware/errorHandler");

class ParcelController {
  async getAllParcels(req, res) {
    try {
      const {
        status,
        startDate,
        endDate,
        page = 1,
        limit = 50,
        agentId,
        customerId,
      } = req.query;

      const query = {};

      if (status) {
        query.status = status;
      }

      if (startDate && endDate) {
        query.createdAt = {
          $gte: new Date(startDate),
          $lte: new Date(endDate),
        };
      }

      if (agentId) {
        query.assignedAgent = agentId;
      }

      if (customerId) {
        query.customer = customerId;
      }

      const skip = (page - 1) * limit;

      const parcels = await Parcel.find(query)
        .populate("customer", "name email phone")
        .populate("assignedAgent", "name phone")
        .sort("-createdAt")
        .skip(skip)
        .limit(parseInt(limit));

      const total = await Parcel.countDocuments(query);

      res.json({
        success: true,
        data: parcels,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      logger.error("Get all parcels error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch parcels",
      });
    }
  }

  // Also add the assignAgent method to ParcelController
  async assignAgent(req, res) {
    try {
      const { parcelId, agentId } = req.body;

      const parcel = await Parcel.findById(parcelId);
      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
      }

      const agent = await User.findById(agentId);
      if (!agent || agent.role !== "agent") {
        return res.status(400).json({
          success: false,
          message: "Invalid agent",
        });
      }

      // Update parcel
      parcel.assignedAgent = agentId;
      parcel.status = "assigned";
      parcel.statusHistory.push({
        status: "assigned",
        notes: `Assigned to agent: ${agent.name}`,
        updatedBy: req.user._id,
      });

      await parcel.save();

      // Log assignment
      await AuditLog.create({
        action: "assignment",
        user: req.user._id,
        entityType: "parcel",
        entityId: parcel._id,
        changes: { assignedAgent: agentId },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      // Send notifications
      await emailService.sendAgentAssignment(agent.email, agent, parcel);

      // Real-time update
      const io = req.app.get("socketio");
      io.to(`agent-${agentId}`).emit("new-assignment", parcel);
      io.to(`parcel-${parcelId}`).emit("agent-assigned", {
        agent: { name: agent.name, phone: agent.phone },
        assignedAt: new Date(),
      });

      res.json({
        success: true,
        message: "Agent assigned successfully",
        data: parcel,
      });
    } catch (error) {
      logger.error("Assign agent error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to assign agent",
      });
    }
  }

  async createParcel(req, res) {
    try {
      const {
        pickupAddress,
        deliveryAddress,
        parcelDetails,
        payment,
        notes,
        priority,
        insurance,
      } = req.body;

      // Generate tracking number
      const trackingNumber = Helpers.generateTrackingNumber();

      // Create parcel
      const parcel = new Parcel({
        trackingNumber,
        customer: req.user._id,
        pickupAddress: {
          ...pickupAddress,
          coordinates: {
            type: "Point",
            coordinates: pickupAddress.coordinates,
          },
        },
        deliveryAddress: {
          ...deliveryAddress,
          coordinates: {
            type: "Point",
            coordinates: deliveryAddress.coordinates,
          },
        },
        parcelDetails,
        payment: {
          ...payment,
          status: payment.method === "prepaid" ? "paid" : "pending",
        },
        notes,
        priority: priority || "normal",
        insurance,
        statusHistory: [
          {
            status: "pending",
            notes: "Parcel booked",
            updatedBy: req.user._id,
          },
        ],
      });

      // Generate QR code and barcode
      parcel.qrCode = await Helpers.generateQRCode(trackingNumber);
      parcel.barcode = await Helpers.generateBarcode(trackingNumber);

      // Calculate estimated delivery
      const distance = Helpers.calculateDistance(
        pickupAddress.coordinates[1],
        pickupAddress.coordinates[0],
        deliveryAddress.coordinates[1],
        deliveryAddress.coordinates[0]
      );

      // Estimate delivery time (assuming average speed of 40km/h)
      const hours = distance / 40;
      parcel.estimatedDelivery = new Date(Date.now() + hours * 60 * 60 * 1000);

      await parcel.save();

      // Log creation
      await AuditLog.create({
        action: "create",
        user: req.user._id,
        entityType: "parcel",
        entityId: parcel._id,
        changes: { trackingNumber: parcel.trackingNumber },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      // Send booking confirmation
      await emailService.sendBookingConfirmation(req.user.email, parcel);

      // Send real-time update
      const io = req.app.get("socketio");
      io.to(`customer-${req.user._id}`).emit("parcel-created", parcel);

      res.status(201).json({
        success: true,
        message: "Parcel booked successfully",
        data: parcel,
      });
    } catch (error) {
      logger.error("Create parcel error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to book parcel",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  }

  async getParcels(req, res) {
    try {
      const { status, page = 1, limit = 10, sort = "-createdAt" } = req.query;
      const query = {};

      // Role-based filtering
      if (req.user.role === "customer") {
        query.customer = req.user._id;
      } else if (req.user.role === "agent") {
        query.assignedAgent = req.user._id;
      }

      // Status filter
      if (status) {
        query.status = status;
      }

      const skip = (page - 1) * limit;

      const parcels = await Parcel.find(query)
        .populate("customer", "name email phone")
        .populate("assignedAgent", "name phone")
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit));

      const total = await Parcel.countDocuments(query);

      res.json({
        success: true,
        data: parcels,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      logger.error("Get parcels error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch parcels",
      });
    }
  }

  async getParcelById(req, res) {
    try {
      const { id } = req.params;

      const query = { _id: id };

      // Security: Customers can only view their own parcels
      if (req.user.role === "customer") {
        query.customer = req.user._id;
      } else if (req.user.role === "agent") {
        query.assignedAgent = req.user._id;
      }

      const parcel = await Parcel.findOne(query)
        .populate("customer", "name email phone address")
        .populate("assignedAgent", "name phone agentInfo")
        .populate("statusHistory.updatedBy", "name role");

      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
      }

      res.json({
        success: true,
        data: parcel,
      });
    } catch (error) {
      logger.error("Get parcel error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch parcel",
      });
    }
  }

  async trackParcel(req, res) {
    try {
      const { trackingNumber } = req.params;

      const parcel = await Parcel.findOne({ trackingNumber })
        .populate("customer", "name")
        .populate("assignedAgent", "name phone")
        .select("-barcode -qrCode");

      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
      }

      // Calculate distance and ETA
      let distance = 0;
      let eta = null;

      if (
        parcel.status !== "delivered" &&
        parcel.assignedAgent?.agentInfo?.currentLocation
      ) {
        const agentLocation =
          parcel.assignedAgent.agentInfo.currentLocation.coordinates;
        const deliveryLocation = parcel.deliveryAddress.coordinates.coordinates;

        const mapsData = await mapsService.calculateDistance(
          agentLocation,
          deliveryLocation
        );
        distance = mapsData.distance / 1000; // Convert to km
        eta = new Date(Date.now() + mapsData.duration * 1000);
      }

      res.json({
        success: true,
        data: {
          parcel,
          trackingInfo: {
            distanceToDestination: distance,
            estimatedArrival: eta,
            currentStatus: parcel.status,
            lastUpdated: parcel.updatedAt,
          },
        },
      });
    } catch (error) {
      logger.error("Track parcel error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to track parcel",
      });
    }
  }

  async updateParcelStatus(req, res) {
    try {
      const { id } = req.params;
      const { status, notes, location } = req.body;

      const parcel = await Parcel.findById(id);
      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
      }

      // Authorization checks
      if (
        req.user.role === "agent" &&
        parcel.assignedAgent.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to update this parcel",
        });
      }

      // Update status with history
      await parcel.updateStatus(status, req.user._id, location, notes);

      // Log status change
      await AuditLog.create({
        action: "status_change",
        user: req.user._id,
        entityType: "parcel",
        entityId: parcel._id,
        changes: { status },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      // Send notifications
      const customer = await User.findById(parcel.customer);
      if (customer) {
        await emailService.sendParcelUpdate(
          customer.email,
          parcel,
          status,
          notes
        );
        // await smsService.sendParcelUpdate(customer.phone, parcel, status);
      }

      // Real-time updates
      const io = req.app.get("socketio");
      io.to(`parcel-${parcel._id}`).emit("status-updated", {
        parcelId: parcel._id,
        status,
        updatedAt: parcel.updatedAt,
        updatedBy: req.user.name,
      });

      // Notify assigned agent
      if (parcel.assignedAgent) {
        io.to(`agent-${parcel.assignedAgent}`).emit(
          "assignment-updated",
          parcel
        );
      }

      res.json({
        success: true,
        message: "Parcel status updated successfully",
        data: parcel,
      });
    } catch (error) {
      logger.error("Update status error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to update parcel status",
      });
    }
  }

  async scanBarcode(req, res) {
    try {
      const { barcode } = req.body;

      const parcel = await Parcel.findOne({
        $or: [{ trackingNumber: barcode }, { barcode: barcode }],
      });

      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
      }

      // Verify agent authorization
      if (
        req.user.role === "agent" &&
        parcel.assignedAgent.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to access this parcel",
        });
      }

      res.json({
        success: true,
        data: {
          parcel: {
            _id: parcel._id,
            trackingNumber: parcel.trackingNumber,
            status: parcel.status,
            customer: parcel.customer,
            pickupAddress: parcel.pickupAddress,
            deliveryAddress: parcel.deliveryAddress,
            payment: parcel.payment,
          },
          actions: this.getAllowedActions(parcel.status, req.user.role),
        },
      });
    } catch (error) {
      logger.error("Barcode scan error:", error);
      res.status(500).json({
        success: false,
        message: "Barcode scan failed",
      });
    }
  }

  getAllowedActions(status, role) {
    const baseActions = ["view_details"];

    if (role === "agent") {
      const agentActions = {
        pending: ["pickup"],
        assigned: ["pickup"],
        picked_up: ["in_transit", "delivered", "failed"],
        in_transit: ["out_for_delivery", "delivered", "failed"],
        out_for_delivery: ["delivered", "failed"],
        delivered: [],
        failed: ["retry"],
        cancelled: [],
        returned: [],
      };
      return [...baseActions, ...(agentActions[status] || [])];
    }

    return baseActions;
  }

  async getDeliveryRoute(req, res) {
    try {
      const agentId = req.user._id;
      const { date = new Date() } = req.query;

      // Find parcels assigned to agent for today
      const startOfDay = new Date(date);
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date(date);
      endOfDay.setHours(23, 59, 59, 999);

      const parcels = await Parcel.find({
        assignedAgent: agentId,
        status: {
          $in: ["assigned", "picked_up", "in_transit", "out_for_delivery"],
        },
        createdAt: { $gte: startOfDay, $lte: endOfDay },
      }).sort("priority");

      if (parcels.length === 0) {
        return res.json({
          success: true,
          message: "No parcels assigned for today",
          data: { route: null, parcels: [] },
        });
      }

      // Get optimized route
      const optimizedRoute = await mapsService.getOptimizedRoute(
        agentId,
        parcels
      );

      // Create or update delivery route
      let deliveryRoute = await DeliveryRoute.findOne({
        agent: agentId,
        date: { $gte: startOfDay, $lte: endOfDay },
      });

      if (!deliveryRoute) {
        deliveryRoute = new DeliveryRoute({
          agent: agentId,
          date,
          parcels: parcels.map((parcel, index) => ({
            parcel: parcel._id,
            sequence: index,
            status: parcel.status,
          })),
          routeOptimization: optimizedRoute,
          status: "planned",
        });
      } else {
        deliveryRoute.parcels = parcels.map((parcel, index) => ({
          parcel: parcel._id,
          sequence: index,
          status: parcel.status,
        }));
        deliveryRoute.routeOptimization = optimizedRoute;
      }

      await deliveryRoute.save();

      // Populate parcel details
      const populatedRoute = await DeliveryRoute.findById(
        deliveryRoute._id
      ).populate(
        "parcels.parcel",
        "trackingNumber pickupAddress deliveryAddress status"
      );

      res.json({
        success: true,
        data: {
          route: populatedRoute,
          mapData: {
            polyline: optimizedRoute.polyline,
            waypoints: optimizedRoute.waypoints,
            totalDistance: (optimizedRoute.distance / 1000).toFixed(2) + " km",
            totalDuration: (optimizedRoute.duration / 60).toFixed(0) + " min",
          },
        },
      });
    } catch (error) {
      logger.error("Get route error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to generate delivery route",
      });
    }
  }

  async cancelParcel(req, res) {
    try {
      const { id } = req.params;
      const { reason } = req.body;

      const parcel = await Parcel.findById(id);

      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
      }

      // Authorization
      if (
        req.user.role === "customer" &&
        parcel.customer.toString() !== req.user._id.toString()
      ) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to cancel this parcel",
        });
      }

      // Check if cancellation is allowed
      if (!["pending", "assigned"].includes(parcel.status)) {
        return res.status(400).json({
          success: false,
          message: "Cannot cancel parcel in current status",
        });
      }

      parcel.status = "cancelled";
      parcel.statusHistory.push({
        status: "cancelled",
        notes: reason || "Cancelled by user",
        updatedBy: req.user._id,
      });

      await parcel.save();

      // Send cancellation notification
      const customer = await User.findById(parcel.customer);
      if (customer) {
        await emailService.sendParcelUpdate(
          customer.email,
          parcel,
          "cancelled",
          reason
        );
      }

      res.json({
        success: true,
        message: "Parcel cancelled successfully",
      });
    } catch (error) {
      logger.error("Cancel parcel error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to cancel parcel",
      });
    }
  }
}

module.exports = new ParcelController();
