const Parcel = require("../models/Parcel");
const User = require("../models/User");
const DeliveryRoute = require("../models/DeliveryRoute");
const Report = require("../models/Report");
const AuditLog = require("../models/AuditLog");
const Helpers = require("../utils/helpers");
const emailService = require("../utils/emailService");
const { logger } = require("../middleware/errorHandler");
const PDFDocument = require("pdfkit");
const { createObjectCsvWriter } = require("csv-writer");

class AdminController {
  async getDashboardStats(req, res) {
    try {
      const { startDate, endDate } = req.query;

      const filter = {};
      if (startDate && endDate) {
        filter.createdAt = {
          $gte: new Date(startDate),
          $lte: new Date(endDate),
        };
      }

      // Calculate stats for last 30 days by default
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const dateFilter = {
        createdAt: { $gte: thirtyDaysAgo },
      };

      // Total bookings
      const totalBookings = await Parcel.countDocuments(dateFilter);

      // Total delivered
      const delivered = await Parcel.countDocuments({
        ...dateFilter,
        status: "delivered",
      });

      // Total failed
      const failed = await Parcel.countDocuments({
        ...dateFilter,
        status: "failed",
      });

      // Total in transit
      const inTransit = await Parcel.countDocuments({
        ...dateFilter,
        status: { $in: ["in_transit", "out_for_delivery", "picked_up"] },
      });

      // Total COD amount
      const codResult = await Parcel.aggregate([
        {
          $match: {
            ...dateFilter,
            "payment.method": "cod",
            status: "delivered",
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: "$payment.codAmount" },
          },
        },
      ]);
      const totalCOD = codResult[0]?.total || 0;

      // Total revenue
      const revenueResult = await Parcel.aggregate([
        {
          $match: {
            ...dateFilter,
            status: "delivered",
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: "$payment.amount" },
          },
        },
      ]);
      const totalRevenue = revenueResult[0]?.total || 0;

      // Agent performance
      const agentStats = await Parcel.aggregate([
        {
          $match: {
            ...dateFilter,
            assignedAgent: { $exists: true },
          },
        },
        {
          $group: {
            _id: "$assignedAgent",
            total: { $sum: 1 },
            delivered: {
              $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
            },
            failed: {
              $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
            },
          },
        },
        { $sort: { total: -1 } },
        { $limit: 10 },
      ]);

      // Populate agent names
      const agentIds = agentStats.map((stat) => stat._id);
      const agents = await User.find({ _id: { $in: agentIds } }, "name email");

      const agentPerformance = agentStats.map((stat) => {
        const agent = agents.find((a) => a._id.equals(stat._id));
        return {
          agentId: stat._id,
          name: agent?.name || "Unknown",
          email: agent?.email || "",
          total: stat.total,
          delivered: stat.delivered,
          failed: stat.failed,
          successRate: ((stat.delivered / stat.total) * 100).toFixed(2),
        };
      });

      // Daily bookings for chart
      const dailyBookings = await Parcel.aggregate([
        { $match: dateFilter },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 30 },
      ]);

      // Parcel types distribution
      const parcelTypes = await Parcel.aggregate([
        { $match: dateFilter },
        {
          $group: {
            _id: "$parcelDetails.type",
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ]);

      res.json({
        success: true,
        data: {
          overview: {
            totalBookings,
            delivered,
            failed,
            inTransit,
            successRate: ((delivered / totalBookings) * 100).toFixed(2),
            totalCOD,
            totalRevenue,
          },
          agentPerformance,
          dailyBookings,
          parcelTypes,
          recentActivities: await AuditLog.find()
            .populate("user", "name role")
            .sort("-timestamp")
            .limit(10),
        },
      });
    } catch (error) {
      logger.error("Dashboard stats error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch dashboard stats",
      });
    }
  }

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

  async getAllUsers(req, res) {
    try {
      const { role, page = 1, limit = 20, search } = req.query;
      const query = {};

      if (role) {
        query.role = role;
      }

      if (search) {
        query.$or = [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
          { phone: { $regex: search, $options: "i" } },
        ];
      }

      const skip = (page - 1) * limit;

      const users = await User.find(query)
        .select("-password")
        .sort("-createdAt")
        .skip(skip)
        .limit(parseInt(limit));

      const total = await User.countDocuments(query);

      res.json({
        success: true,
        data: users,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      logger.error("Get users error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch users",
      });
    }
  }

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

  async generateReport(req, res) {
    try {
      const {
        type = "daily",
        format = "pdf",
        startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        endDate = new Date(),
      } = req.body;

      // Generate report data
      const reportData = await this.compileReportData(startDate, endDate);

      // Create report record
      const report = new Report({
        type,
        title: `${
          type.charAt(0).toUpperCase() + type.slice(1)
        } Report - ${new Date().toLocaleDateString()}`,
        generatedBy: req.user._id,
        dateRange: { start: startDate, end: endDate },
        data: reportData,
        format,
      });

      await report.save();

      // Generate file based on format
      let fileUrl;
      if (format === "pdf") {
        fileUrl = await this.generatePDF(report);
      } else if (format === "csv") {
        fileUrl = await this.generateCSV(report);
      }

      report.fileUrl = fileUrl;
      await report.save();

      // Log report generation
      await AuditLog.create({
        action: "export",
        user: req.user._id,
        entityType: "report",
        entityId: report._id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });

      res.json({
        success: true,
        message: "Report generated successfully",
        data: {
          report,
          downloadUrl: fileUrl,
        },
      });
    } catch (error) {
      logger.error("Generate report error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to generate report",
      });
    }
  }

  async compileReportData(startDate, endDate) {
    const filter = {
      createdAt: { $gte: startDate, $lte: endDate },
    };

    // Basic stats
    const totalBookings = await Parcel.countDocuments(filter);
    const delivered = await Parcel.countDocuments({
      ...filter,
      status: "delivered",
    });
    const failed = await Parcel.countDocuments({ ...filter, status: "failed" });

    // Revenue stats
    const revenueResult = await Parcel.aggregate([
      { $match: { ...filter, status: "delivered" } },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: "$payment.amount" },
          totalCOD: {
            $sum: {
              $cond: [
                { $eq: ["$payment.method", "cod"] },
                "$payment.codAmount",
                0,
              ],
            },
          },
        },
      },
    ]);

    // Agent performance
    const agentStats = await Parcel.aggregate([
      { $match: { ...filter, assignedAgent: { $exists: true } } },
      {
        $group: {
          _id: "$assignedAgent",
          total: { $sum: 1 },
          delivered: {
            $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
          },
          failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
        },
      },
    ]);

    // Get agent details
    const agentIds = agentStats.map((stat) => stat._id);
    const agents = await User.find({ _id: { $in: agentIds } }, "name email");

    const agentPerformance = agentStats.map((stat) => {
      const agent = agents.find((a) => a._id.equals(stat._id));
      return {
        agentId: stat._id,
        name: agent?.name || "Unknown",
        deliveries: stat.total,
        successRate:
          stat.total > 0 ? ((stat.delivered / stat.total) * 100).toFixed(2) : 0,
        averageRating: 4.5, // This would come from actual ratings in a real system
      };
    });

    // Area-wise distribution
    const pickupAreas = await Parcel.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$pickupAddress.city",
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]);

    const deliveryAreas = await Parcel.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$deliveryAddress.city",
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]);

    // Parcel types
    const parcelTypes = await Parcel.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$parcelDetails.type",
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
    ]);

    return {
      totalBookings,
      totalDeliveries: delivered,
      totalRevenue: revenueResult[0]?.totalRevenue || 0,
      codAmount: revenueResult[0]?.totalCOD || 0,
      failedDeliveries: failed,
      averageDeliveryTime: 24, // This would be calculated from actual delivery times
      agentPerformance,
      topPickupAreas: pickupAreas.map((area) => ({
        area: area._id,
        count: area.count,
      })),
      topDeliveryAreas: deliveryAreas.map((area) => ({
        area: area._id,
        count: area.count,
      })),
      parcelTypes: parcelTypes.map((type) => ({
        type: type._id,
        count: type.count,
      })),
    };
  }

  async generatePDF(report) {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 50 });
        const buffers = [];

        doc.on("data", buffers.push.bind(buffers));
        doc.on("end", () => {
          const pdfData = Buffer.concat(buffers);
          // In production, save to cloud storage and return URL
          const fileUrl = `reports/${report._id}.pdf`;
          resolve(fileUrl);
        });

        // Add content to PDF
        doc.fontSize(20).text(report.title, { align: "center" });
        doc.moveDown();

        doc
          .fontSize(12)
          .text(
            `Period: ${new Date(
              report.dateRange.start
            ).toLocaleDateString()} - ${new Date(
              report.dateRange.end
            ).toLocaleDateString()}`
          );
        doc.text(`Generated on: ${new Date().toLocaleDateString()}`);
        doc.moveDown();

        // Add report data
        const data = report.data;

        doc.fontSize(14).text("Overview", { underline: true });
        doc.fontSize(12);
        doc.text(`Total Bookings: ${data.totalBookings}`);
        doc.text(`Total Deliveries: ${data.totalDeliveries}`);
        doc.text(`Failed Deliveries: ${data.failedDeliveries}`);
        doc.text(`Total Revenue: $${data.totalRevenue}`);
        doc.text(`COD Collected: $${data.codAmount}`);
        doc.moveDown();

        // Add more sections as needed...

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  async generateCSV(report) {
    const csvWriter = createObjectCsvWriter({
      path: `reports/${report._id}.csv`,
      header: [
        { id: "metric", title: "Metric" },
        { id: "value", title: "Value" },
      ],
    });

    const records = [
      { metric: "Total Bookings", value: report.data.totalBookings },
      { metric: "Total Deliveries", value: report.data.totalDeliveries },
      { metric: "Failed Deliveries", value: report.data.failedDeliveries },
      { metric: "Total Revenue", value: report.data.totalRevenue },
      { metric: "COD Collected", value: report.data.codAmount },
    ];

    await csvWriter.writeRecords(records);
    return `reports/${report._id}.csv`;
  }

  async updateUserStatus(req, res) {
    try {
      const { userId } = req.params;
      const { isActive } = req.body;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: "User not found",
        });
      }

      user.isActive = isActive;
      await user.save();

      res.json({
        success: true,
        message: `User ${isActive ? "activated" : "deactivated"} successfully`,
      });
    } catch (error) {
      logger.error("Update user status error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to update user status",
      });
    }
  }
}

module.exports = new AdminController();
