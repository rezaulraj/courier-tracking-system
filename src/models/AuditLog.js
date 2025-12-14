const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema({
  action: {
    type: String,
    required: true,
    enum: [
      "create",
      "update",
      "delete",
      "login",
      "logout",
      "status_change",
      "assignment",
      "payment",
      "export",
    ],
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
  },
  entityType: {
    type: String,
    required: true,
  },
  entityId: mongoose.Schema.Types.ObjectId,
  changes: mongoose.Schema.Types.Mixed,
  ipAddress: String,
  userAgent: String,
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model("AuditLog", auditLogSchema);
