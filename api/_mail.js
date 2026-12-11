const nodemailer = require("nodemailer");
const BUSINESS = "Granite Tax Sewa";
function transport() {
  return nodemailer.createTransport({
    host: "mail.spacemail.com", port: 465, secure: true,
    auth: { user: process.env.SPACEMAIL_USER, pass: process.env.SPACEMAIL_PASS }
  });
}
const from = () => ({ name: BUSINESS, address: process.env.SPACEMAIL_USER });
const alertTo = () => process.env.ALERT_TO || process.env.SPACEMAIL_USER;
const configured = () => !!(process.env.SPACEMAIL_USER && process.env.SPACEMAIL_PASS);
module.exports = { transport, from, alertTo, configured, BUSINESS };
