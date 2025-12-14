const QRCode = require("qrcode");
const bwipjs = require("bwip-js");

class Helpers {
  static generateTrackingNumber() {
    const prefix = "TRK";
    const timestamp = Date.now().toString().slice(-8);
    const random = Math.floor(Math.random() * 10000)
      .toString()
      .padStart(4, "0");
    return `${prefix}${timestamp}${random}`;
  }

  static async generateQRCode(trackingNumber) {
    try {
      const url = `${process.env.QR_CODE_BASE_URL}${trackingNumber}`;
      const qrCode = await QRCode.toDataURL(url);
      return qrCode;
    } catch (error) {
      console.error("QR Code generation failed:", error);
      return null;
    }
  }

  static async generateBarcode(trackingNumber) {
    try {
      const barcode = await bwipjs.toBuffer({
        bcid: "code128",
        text: trackingNumber,
        scale: 3,
        height: 10,
        includetext: true,
        textxalign: "center",
      });
      return barcode.toString("base64");
    } catch (error) {
      console.error("Barcode generation failed:", error);
      return null;
    }
  }

  static calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRad(lat2 - lat1);
    const dLon = this.toRad(lon2 - lon1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(lat1)) *
        Math.cos(this.toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c; // Distance in km
  }

  static toRad(degrees) {
    return degrees * (Math.PI / 180);
  }

  static formatAddress(address) {
    return `${address.street}, ${address.city}, ${address.state} ${address.postalCode}, ${address.country}`;
  }

  static getStatusColor(status) {
    const colors = {
      pending: "warning",
      assigned: "info",
      picked_up: "primary",
      in_transit: "primary",
      out_for_delivery: "info",
      delivered: "success",
      failed: "danger",
      cancelled: "secondary",
      returned: "warning",
    };
    return colors[status] || "secondary";
  }
}

module.exports = Helpers;
