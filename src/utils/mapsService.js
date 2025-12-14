const { Client } = require("@googlemaps/google-maps-services-js");
const Parcel = require("../models/Parcel");

class MapsService {
  constructor() {
    this.client = new Client({});
    this.apiKey = process.env.GOOGLE_MAPS_API_KEY;
  }

  async getOptimizedRoute(agentId, parcels) {
    try {
      const waypoints = [];

      for (const parcel of parcels) {
        waypoints.push({
          location: {
            lat: parcel.pickupAddress.coordinates.coordinates[1],
            lng: parcel.pickupAddress.coordinates.coordinates[0],
          },
          stopover: true,
        });

        waypoints.push({
          location: {
            lat: parcel.deliveryAddress.coordinates.coordinates[1],
            lng: parcel.deliveryAddress.coordinates.coordinates[0],
          },
          stopover: true,
        });
      }

      const response = await this.client.directions({
        params: {
          origin: waypoints[0].location,
          destination: waypoints[waypoints.length - 1].location,
          waypoints: waypoints.slice(1, -1),
          optimize: true,
          key: this.apiKey,
        },
      });

      if (response.data.status === "OK") {
        const route = response.data.routes[0];
        return {
          polyline: route.overview_polyline.points,
          distance: route.legs.reduce(
            (sum, leg) => sum + leg.distance.value,
            0
          ),
          duration: route.legs.reduce(
            (sum, leg) => sum + leg.duration.value,
            0
          ),
          waypoints: route.waypoint_order.map((index, i) => ({
            ...waypoints[index],
            parcelId: parcels[Math.floor(index / 2)]._id,
            type: index % 2 === 0 ? "pickup" : "delivery",
          })),
        };
      }

      throw new Error("Route optimization failed");
    } catch (error) {
      console.error("Maps API error:", error);
      throw error;
    }
  }

  async calculateDistance(origin, destination) {
    try {
      const response = await this.client.distancematrix({
        params: {
          origins: [{ lat: origin[1], lng: origin[0] }],
          destinations: [{ lat: destination[1], lng: destination[0] }],
          key: this.apiKey,
        },
      });

      if (response.data.status === "OK") {
        const element = response.data.rows[0].elements[0];
        return {
          distance: element.distance.value, // meters
          duration: element.duration.value, // seconds
        };
      }

      throw new Error("Distance calculation failed");
    } catch (error) {
      console.error("Distance calculation error:", error);
      return { distance: 0, duration: 0 };
    }
  }

  async geocodeAddress(address) {
    try {
      const response = await this.client.geocode({
        params: {
          address: `${address.street}, ${address.city}, ${address.state} ${address.postalCode}, ${address.country}`,
          key: this.apiKey,
        },
      });

      if (response.data.status === "OK") {
        const location = response.data.results[0].geometry.location;
        return {
          coordinates: [location.lng, location.lat],
          formattedAddress: response.data.results[0].formatted_address,
        };
      }

      throw new Error("Geocoding failed");
    } catch (error) {
      console.error("Geocoding error:", error);
      return null;
    }
  }

  async getNearbyAgents(location, radius = 5000) {
    // This would require geospatial query on agents collection
    // Using MongoDB's geospatial queries
    return []; // Implement based on your agent location data
  }
}

module.exports = new MapsService();
