const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  seller: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  amount: {
    type: Number,
    required: true,
    default: 30
  },
  currency: {
    type: String,
    default: 'BS'
  },
  paymentMethod: {
    type: String,
    required: true,
    enum: ['qr', 'transferencia', 'efectivo']
  },
  transactionId: String,
  status: {
    type: String,
    enum: ['pending', 'completed', 'failed', 'cancelled'],
    default: 'pending'
  },
  paymentDate: {
    type: Date,
    default: Date.now
  },
  expirationDate: {
    type: Date,
    default: () => new Date(+new Date() + 30*24*60*60*1000) // 30 días
  },
  receiptImage: {
    url: String,
    public_id: String
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Payment', paymentSchema);