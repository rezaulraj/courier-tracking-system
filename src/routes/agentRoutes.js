const express = require('express');
const router = express.Router();
const agentController = require('../controllers/agentController');
const { auth, roleMiddleware } = require('../middleware/auth');

// All routes require agent role
router.use(auth, roleMiddleware('agent'));

// Parcel management
router.get('/parcels', agentController.getAssignedParcels);
router.get('/route', agentController.getTodayRoute);
router.put('/location', agentController.updateLocation);

// Delivery operations
router.put('/parcels/:parcelId/deliver', agentController.completeDelivery);
router.put('/parcels/:parcelId/fail', agentController.markAsFailed);

// Performance
router.get('/performance', agentController.getPerformanceStats);

module.exports = router;