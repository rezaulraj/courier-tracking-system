const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const http = require("http");
const socketIo = require("socket.io");
require("dotenv").config();

// Import routes
const authRoutes = require("./routes/authRoutes");
const parcelRoutes = require("./routes/parcelRoutes");
const adminRoutes = require("./routes/adminRoutes");
const agentRoutes = require("./routes/agentRoutes");

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"],
  },
});

// Security middleware
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
});
app.use("/api", limiter);

// Make io accessible in routes
app.use((req, res, next) => {
  req.io = io;
  next();
});

// MongoDB connection
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => console.log("MongoDB connected successfully"))
  .catch((err) => console.error("MongoDB connection error:", err));

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/parcels", parcelRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/agent", agentRoutes);

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date(),
    service: "Courier Tracking System",
  });
});

// Home route
app.get("/", (req, res) => {
  res.json({
    message: "Courier Tracking System API",
    version: "1.0.0",
    endpoints: {
      auth: "/api/auth",
      parcels: "/api/parcels",
      admin: "/api/admin",
      agent: "/api/agent",
    },
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    message: "Something went wrong!",
    error: process.env.NODE_ENV === "development" ? err.message : undefined,
  });
});

// Socket.IO connection handling
io.on("connection", (socket) => {
  console.log("New client connected:", socket.id);

  // Join customer room
  socket.on("join-customer", (userId) => {
    socket.join(`customer-${userId}`);
    console.log(`Customer ${userId} joined room`);
  });

  // Join agent room
  socket.on("join-agent", (agentId) => {
    socket.join(`agent-${agentId}`);
    console.log(`Agent ${agentId} joined room`);
  });

  // Join admin room
  socket.on("join-admin", () => {
    socket.join("admin-room");
    console.log("Admin joined room");
  });

  // Join parcel tracking room
  socket.on("join-parcel", (parcelId) => {
    socket.join(`parcel-${parcelId}`);
    console.log(`Socket joined parcel room: ${parcelId}`);
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || "development"}`);
});
