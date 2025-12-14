const nodemailer = require("nodemailer");
const Notification = require("../models/Notification");

class EmailService {
  constructor() {
    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT,
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }

  async sendParcelUpdate(to, parcel, status, notes = "") {
    const subject = `Parcel ${parcel.trackingNumber} Status Update`;

    const statusMessages = {
      assigned: `Your parcel has been assigned to a delivery agent`,
      picked_up: `Your parcel has been picked up by the delivery agent`,
      in_transit: `Your parcel is in transit`,
      out_for_delivery: `Your parcel is out for delivery`,
      delivered: `Your parcel has been delivered successfully`,
      failed: `Delivery attempt failed for your parcel`,
      cancelled: `Your parcel has been cancelled`,
    };

    const message = `
      <h2>Parcel Status Update</h2>
      <p><strong>Tracking Number:</strong> ${parcel.trackingNumber}</p>
      <p><strong>Status:</strong> ${status.replace("_", " ").toUpperCase()}</p>
      ${notes ? `<p><strong>Notes:</strong> ${notes}</p>` : ""}
      <p><strong>Pickup Address:</strong> ${this.formatAddress(
        parcel.pickupAddress
      )}</p>
      <p><strong>Delivery Address:</strong> ${this.formatAddress(
        parcel.deliveryAddress
      )}</p>
      <p>Track your parcel: ${process.env.QR_CODE_BASE_URL}${
      parcel.trackingNumber
    }</p>
    `;

    await this.sendEmail(to, subject, message);

    // Save notification
    await Notification.create({
      user: parcel.customer,
      type: "email",
      title: subject,
      message: statusMessages[status] || "Parcel status updated",
      relatedEntity: { type: "parcel", id: parcel._id },
      metadata: { status, trackingNumber: parcel.trackingNumber },
    });
  }

  async sendBookingConfirmation(to, parcel) {
    const subject = `Parcel Booking Confirmation - ${parcel.trackingNumber}`;

    const message = `
      <h2>Parcel Booking Confirmed</h2>
      <p>Thank you for booking with us. Here are your parcel details:</p>
      
      <h3>Parcel Information</h3>
      <p><strong>Tracking Number:</strong> ${parcel.trackingNumber}</p>
      <p><strong>Weight:</strong> ${parcel.parcelDetails.weight} kg</p>
      <p><strong>Type:</strong> ${parcel.parcelDetails.type}</p>
      
      <h3>Address Details</h3>
      <p><strong>Pickup:</strong> ${this.formatAddress(
        parcel.pickupAddress
      )}</p>
      <p><strong>Delivery:</strong> ${this.formatAddress(
        parcel.deliveryAddress
      )}</p>
      
      <h3>Payment Details</h3>
      <p><strong>Amount:</strong> $${parcel.payment.amount}</p>
      <p><strong>Method:</strong> ${parcel.payment.method.toUpperCase()}</p>
      ${
        parcel.payment.method === "cod"
          ? `<p><strong>COD Amount:</strong> $${parcel.payment.codAmount}</p>`
          : ""
      }
      
      <p>Track your parcel: ${process.env.QR_CODE_BASE_URL}${
      parcel.trackingNumber
    }</p>
      
      <p>Thank you for choosing our service!</p>
    `;

    await this.sendEmail(to, subject, message);
  }

  async sendAgentAssignment(to, agent, parcel) {
    const subject = `New Delivery Assignment - ${parcel.trackingNumber}`;

    const message = `
      <h2>New Delivery Assignment</h2>
      <p>You have been assigned a new parcel for delivery.</p>
      
      <h3>Parcel Details</h3>
      <p><strong>Tracking Number:</strong> ${parcel.trackingNumber}</p>
      <p><strong>Pickup Address:</strong> ${this.formatAddress(
        parcel.pickupAddress
      )}</p>
      <p><strong>Delivery Address:</strong> ${this.formatAddress(
        parcel.deliveryAddress
      )}</p>
      <p><strong>Customer Phone:</strong> ${parcel.customer?.phone || "N/A"}</p>
      
      <h3>Instructions</h3>
      <p>1. Proceed to pickup location</p>
      <p>2. Scan the QR code/barcode</p>
      <p>3. Update status in the app</p>
      
      <p>Estimated Delivery: ${
        parcel.estimatedDelivery
          ? new Date(parcel.estimatedDelivery).toLocaleDateString()
          : "Not set"
      }</p>
    `;

    await this.sendEmail(to, subject, message);
  }

  async sendEmail(to, subject, html) {
    try {
      const mailOptions = {
        from: process.env.EMAIL_FROM,
        to,
        subject,
        html,
      };

      await this.transporter.sendMail(mailOptions);
      console.log(`Email sent to ${to}: ${subject}`);
    } catch (error) {
      console.error("Email sending failed:", error);
      throw error;
    }
  }

  formatAddress(address) {
    return `${address.street}, ${address.city}, ${address.state} ${address.postalCode}, ${address.country}`;
  }
}

module.exports = new EmailService();
