const Parcel = require("../models/Parcel");
const User = require("../models/User");
const DeliveryRoute = require("../models/DeliveryRoute");
const AuditLog = require("../models/AuditLog");
const mapsService = require("../utils/mapsService");
const { logger } = require("../middleware/errorHandler");

class AgentController {
  async getAssignedParcels(req, res) {
    try {
      const { status, date } = req.query;

      const query = {
        assignedAgent: req.user._id,
      };

      if (status) {
        query.status = status;
      }

      if (date) {
        const selectedDate = new Date(date);
        const startOfDay = new Date(selectedDate.setHours(0, 0, 0, 0));
        const endOfDay = new Date(selectedDate.setHours(23, 59, 59, 999));

        query.createdAt = {
          $gte: startOfDay,
          $lte: endOfDay,
        };
      }

      const parcels = await Parcel.find(query)
        .populate("customer", "name phone address")
        .sort("priority")
        .lean();

      // Add distance and ETA for each parcel
      const enrichedParcels = await Promise.all(
        parcels.map(async (parcel) => {
          let distance = 0;
          let eta = null;

          if (parcel.status !== "delivered") {
            const fromLocation = req.user.agentInfo?.currentLocation
              ?.coordinates || [0, 0];
            const toLocation =
              parcel.status === "picked_up"
                ? parcel.deliveryAddress.coordinates.coordinates
                : parcel.pickupAddress.coordinates.coordinates;

            const mapsData = await mapsService.calculateDistance(
              fromLocation,
              toLocation
            );
            distance = mapsData.distance;
            eta = new Date(Date.now() + mapsData.duration * 1000);
          }

          return {
            ...parcel,
            trackingInfo: {
              distance: (distance / 1000).toFixed(2) + " km",
              estimatedArrival: eta,
              statusColor: this.getStatusColor(parcel.status),
            },
          };
        })
      );

      res.json({
        success: true,
        data: enrichedParcels,
      });
    } catch (error) {
      logger.error("Get assigned parcels error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch assigned parcels",
      });
    }
  }

  async updateLocation(req, res) {
    try {
      const { coordinates } = req.body;

      if (
        !coordinates ||
        !Array.isArray(coordinates) ||
        coordinates.length !== 2
      ) {
        return res.status(400).json({
          success: false,
          message: "Valid coordinates are required [longitude, latitude]",
        });
      }

      req.user.agentInfo.currentLocation = {
        type: "Point",
        coordinates,
      };

      await req.user.save();

      // Log location update
      await AuditLog.create({
        action: "update",
        user: req.user._id,
        entityType: "agent",
        changes: { location: coordinates },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      // Real-time location broadcast (for admin tracking)
      const io = req.app.get("socketio");
      io.to("admin-room").emit("agent-location-update", {
        agentId: req.user._id,
        name: req.user.name,
        location: coordinates,
        timestamp: new Date(),
      });

      res.json({
        success: true,
        message: "Location updated successfully",
      });
    } catch (error) {
      logger.error("Update location error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to update location",
      });
    }
  }

  async getTodayRoute(req, res) {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const route = await DeliveryRoute.findOne({
        agent: req.user._id,
        date: { $gte: today },
      }).populate(
        "parcels.parcel",
        "trackingNumber pickupAddress deliveryAddress status payment"
      );

      if (!route) {
        return res.json({
          success: true,
          message: "No route planned for today",
          data: null,
        });
      }

      // Start route if not started
      if (route.status === "planned") {
        route.status = "in_progress";
        route.startTime = new Date();
        await route.save();
      }

      res.json({
        success: true,
        data: route,
      });
    } catch (error) {
      logger.error("Get today route error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch today's route",
      });
    }
  }

  async completeDelivery(req, res) {
    try {
      const { parcelId } = req.params;
      const { signature, proof, notes } = req.body;

      const parcel = await Parcel.findOne({
        _id: parcelId,
        assignedAgent: req.user._id,
      });

      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found or not assigned to you",
        });
      }

      // Update parcel status
      parcel.status = "delivered";
      parcel.actualDelivery = new Date();
      parcel.signature = signature;
      parcel.deliveryProof = proof || [];

      parcel.statusHistory.push({
        status: "delivered",
        notes: notes || "Delivered successfully",
        updatedBy: req.user._id,
        location: req.user.agentInfo?.currentLocation,
      });

      await parcel.save();

      // Update agent stats
      req.user.agentInfo.totalDeliveries += 1;
      await req.user.save();

      // Update delivery route
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const route = await DeliveryRoute.findOne({
        agent: req.user._id,
        date: { $gte: today },
      });

      if (route) {
        const parcelInRoute = route.parcels.find(
          (p) => p.parcel.toString() === parcelId
        );
        if (parcelInRoute) {
          parcelInRoute.status = "delivered";
          parcelInRoute.actualTime = new Date();
          route.metrics.parcelsDelivered += 1;

          if (parcel.payment.method === "cod") {
            route.metrics.totalCodCollected += parcel.payment.codAmount;
          }

          // Check if all parcels are delivered
          const allDelivered = route.parcels.every(
            (p) => p.status === "delivered"
          );
          if (allDelivered) {
            route.status = "completed";
            route.endTime = new Date();
          }

          await route.save();
        }
      }

      // Log delivery
      await AuditLog.create({
        action: "status_change",
        user: req.user._id,
        entityType: "parcel",
        entityId: parcel._id,
        changes: { status: "delivered" },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      // Real-time notification
      const io = req.app.get("socketio");
      io.to(`parcel-${parcelId}`).emit("delivery-completed", {
        parcelId,
        deliveredAt: parcel.actualDelivery,
        deliveredBy: req.user.name,
      });

      res.json({
        success: true,
        message: "Delivery completed successfully",
        data: parcel,
      });
    } catch (error) {
      logger.error("Complete delivery error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to complete delivery",
      });
    }
  }

  async markAsFailed(req, res) {
    try {
      const { parcelId } = req.params;
      const { reason, nextAttempt } = req.body;

      const parcel = await Parcel.findOne({
        _id: parcelId,
        assignedAgent: req.user._id,
      });

      if (!parcel) {
        return res.status(404).json({
          success: false,
          message: "Parcel not found or not assigned to you",
        });
      }

      // Update parcel status
      parcel.status = "failed";
      parcel.statusHistory.push({
        status: "failed",
        notes: reason || "Delivery failed",
        updatedBy: req.user._id,
      });

      if (nextAttempt) {
        parcel.estimatedDelivery = new Date(nextAttempt);
      }

      await parcel.save();

      // Update delivery route
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const route = await DeliveryRoute.findOne({
        agent: req.user._id,
        date: { $gte: today },
      });

      if (route) {
        const parcelInRoute = route.parcels.find(
          (p) => p.parcel.toString() === parcelId
        );
        if (parcelInRoute) {
          parcelInRoute.status = "failed";
          route.metrics.parcelsFailed += 1;
          await route.save();
        }
      }

      res.json({
        success: true,
        message: "Marked as failed delivery",
        data: parcel,
      });
    } catch (error) {
      logger.error("Mark as failed error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to update delivery status",
      });
    }
  }

  async getPerformanceStats(req, res) {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const stats = await Parcel.aggregate([
        {
          $match: {
            assignedAgent: req.user._id,
            createdAt: { $gte: thirtyDaysAgo },
          },
        },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]);

      const totalParcels = stats.reduce((sum, stat) => sum + stat.count, 0);
      const delivered =
        stats.find((stat) => stat._id === "delivered")?.count || 0;
      const failed = stats.find((stat) => stat._id === "failed")?.count || 0;

      // Weekly performance
      const weeklyStats = await Parcel.aggregate([
        {
          $match: {
            assignedAgent: req.user._id,
            createdAt: { $gte: thirtyDaysAgo },
          },
        },
        {
          $group: {
            _id: {
              week: { $week: "$createdAt" },
              year: { $year: "$createdAt" },
            },
            delivered: {
              $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
            },
            total: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": -1, "_id.week": -1 } },
        { $limit: 4 },
      ]);

      res.json({
        success: true,
        data: {
          overview: {
            totalParcels,
            delivered,
            failed,
            successRate:
              totalParcels > 0
                ? ((delivered / totalParcels) * 100).toFixed(2)
                : 0,
          },
          weeklyStats,
          currentRating: req.user.agentInfo.rating,
          totalDeliveries: req.user.agentInfo.totalDeliveries,
        },
      });
    } catch (error) {
      logger.error("Get performance stats error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch performance stats",
      });
    }
  }

  getStatusColor(status) {
    const colors = {
      pending: "#ffc107",
      assigned: "#17a2b8",
      picked_up: "#007bff",
      in_transit: "#6610f2",
      out_for_delivery: "#20c997",
      delivered: "#28a745",
      failed: "#dc3545",
      cancelled: "#6c757d",
      returned: "#fd7e14",
    };
    return colors[status] || "#6c757d";
  }
}

module.exports = new AgentController();
