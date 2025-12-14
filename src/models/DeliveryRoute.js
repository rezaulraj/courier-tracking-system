const mongoose = require("mongoose");

const deliveryRouteSchema = new mongoose.Schema(
  {
    agent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    parcels: [
      {
        parcel: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Parcel",
        },
        sequence: Number,
        estimatedTime: Date,
        actualTime: Date,
        status: String,
      },
    ],
    routeOptimization: {
      waypoints: [
        {
          coordinates: [Number], // [longitude, latitude]
          type: {
            type: String,
            enum: ["pickup", "delivery", "waypoint"],
          },
          parcelId: mongoose.Schema.Types.ObjectId,
          address: String,
        },
      ],
      polyline: String, // Encoded polyline from Google Maps
      totalDistance: Number, // in meters
      totalDuration: Number, // in seconds
    },
    startTime: Date,
    endTime: Date,
    status: {
      type: String,
      enum: ["planned", "in_progress", "completed", "cancelled"],
      default: "planned",
    },
    metrics: {
      parcelsDelivered: {
        type: Number,
        default: 0,
      },
      parcelsFailed: {
        type: Number,
        default: 0,
      },
      totalCodCollected: {
        type: Number,
        default: 0,
      },
      distanceTraveled: Number,
      fuelConsumed: Number,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("DeliveryRoute", deliveryRouteSchema);
