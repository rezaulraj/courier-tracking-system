const mongoose = require("mongoose");

const reportSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["daily", "weekly", "monthly", "custom"],
      required: true,
    },
    title: {
      type: String,
      required: true,
    },
    generatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    dateRange: {
      start: Date,
      end: Date,
    },
    data: {
      totalBookings: Number,
      totalDeliveries: Number,
      totalRevenue: Number,
      codAmount: Number,
      failedDeliveries: Number,
      averageDeliveryTime: Number,
      agentPerformance: [
        {
          agentId: mongoose.Schema.Types.ObjectId,
          name: String,
          deliveries: Number,
          successRate: Number,
          averageRating: Number,
        },
      ],
      topPickupAreas: [
        {
          area: String,
          count: Number,
        },
      ],
      topDeliveryAreas: [
        {
          area: String,
          count: Number,
        },
      ],
      parcelTypes: [
        {
          type: String,
          count: Number,
        },
      ],
    },
    fileUrl: String,
    format: {
      type: String,
      enum: ["csv", "pdf", "excel"],
      default: "pdf",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Report", reportSchema);
