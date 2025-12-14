const mongoose = require("mongoose");

const parcelSchema = new mongoose.Schema(
  {
    trackingNumber: {
      type: String,
      required: true,
      unique: true, // This creates an index automatically
      uppercase: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAgent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    pickupAddress: {
      street: String,
      city: String,
      state: String,
      country: String,
      postalCode: String,
      coordinates: {
        type: {
          type: String,
          enum: ["Point"],
          default: "Point",
        },
        coordinates: {
          type: [Number], // [longitude, latitude]
          required: true,
        },
      },
    },
    deliveryAddress: {
      street: String,
      city: String,
      state: String,
      country: String,
      postalCode: String,
      coordinates: {
        type: {
          type: String,
          enum: ["Point"],
          default: "Point",
        },
        coordinates: {
          type: [Number], // [longitude, latitude]
          required: true,
        },
      },
    },
    parcelDetails: {
      weight: {
        type: Number,
        required: true, // in kg
      },
      dimensions: {
        length: Number, // in cm
        width: Number,
        height: Number,
      },
      type: {
        type: String,
        enum: [
          "document",
          "package",
          "fragile",
          "liquid",
          "electronics",
          "other",
        ],
        default: "package",
      },
      description: String,
    },
    payment: {
      method: {
        type: String,
        enum: ["cod", "prepaid"],
        default: "prepaid",
      },
      amount: {
        type: Number,
        required: true,
      },
      codAmount: {
        type: Number,
        default: 0,
      },
      status: {
        type: String,
        enum: ["pending", "paid", "failed"],
        default: "pending",
      },
      transactionId: String,
    },
    status: {
      type: String,
      enum: [
        "pending", // Booking created, waiting for agent assignment
        "assigned", // Agent assigned
        "picked_up", // Agent picked up parcel
        "in_transit", // Parcel is on the way
        "out_for_delivery", // Reached delivery area
        "delivered", // Successfully delivered
        "failed", // Delivery failed
        "cancelled", // Cancelled by customer/admin
        "returned", // Returned to sender
      ],
      default: "pending",
    },
    statusHistory: [
      {
        status: String,
        timestamp: {
          type: Date,
          default: Date.now,
        },
        location: {
          type: {
            type: String,
            enum: ["Point"],
            default: "Point",
          },
          coordinates: {
            type: [Number],
          },
        },
        notes: String,
        updatedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      },
    ],
    estimatedDelivery: Date,
    actualDelivery: Date,
    qrCode: String, // URL or base64 of QR code
    barcode: String, // Barcode data
    notes: String,
    priority: {
      type: String,
      enum: ["low", "normal", "high", "express"],
      default: "normal",
    },
    insurance: {
      isInsured: {
        type: Boolean,
        default: false,
      },
      amount: Number,
    },
    signature: String, // URL to delivery signature image
    deliveryProof: [
      {
        type: String, // URLs to delivery proof images
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Indexes for better query performance - REMOVED DUPLICATE trackingNumber index
parcelSchema.index({ customer: 1 });
parcelSchema.index({ assignedAgent: 1 });
parcelSchema.index({ status: 1 });
parcelSchema.index({ createdAt: -1 });
parcelSchema.index({ "pickupAddress.coordinates": "2dsphere" });
parcelSchema.index({ "deliveryAddress.coordinates": "2dsphere" });

// Method to update status with history tracking
parcelSchema.methods.updateStatus = async function (
  newStatus,
  userId,
  location,
  notes
) {
  this.statusHistory.push({
    status: this.status,
    timestamp: new Date(),
    location: location,
    notes: notes,
    updatedBy: userId,
  });

  this.status = newStatus;

  if (newStatus === "delivered") {
    this.actualDelivery = new Date();
  }

  return this.save();
};

module.exports = mongoose.model("Parcel", parcelSchema);
