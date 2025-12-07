const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'El título es requerido'],
    trim: true
  },
  description: {
    type: String,
    required: [true, 'La descripción es requerida']
  },
  price: {
    type: Number,
    required: [true, 'El precio es requerido'],
    min: [0, 'El precio no puede ser negativo']
  },
  currency: {
    type: String,
    default: 'BS',
    enum: ['BS', 'USD']
  },
  images: [{
    url: String,
    public_id: String
  }],
  category: {
    type: String,
    required: true,
    enum: ['Electrónica', 'Ropa', 'Hogar', 'Automotriz', 'Servicios', 'Otros']
  },
  location: {
    city: {
      type: String,
      default: 'Santa Cruz'
    },
    zone: String
  },
  seller: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  status: {
    type: String,
    enum: ['active', 'expired', 'inactive', 'paid'],
    default: 'active'
  },
  isFeatured: {
    type: Boolean,
    default: false
  },
  isFree: {
    type: Boolean,
    default: true
  },
  freePeriodEnd: {
    type: Date,
    default: () => new Date(+new Date() + 14*24*60*60*1000) // 2 semanas
  },
  paymentDate: Date,
  views: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Índices para búsqueda
productSchema.index({ title: 'text', description: 'text' });
productSchema.index({ status: 1, freePeriodEnd: 1 });

// Middleware para actualizar fecha de modificación
productSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Verificar si el período gratuito ha expirado
productSchema.methods.checkFreePeriod = function() {
  if (this.isFree && this.freePeriodEnd < new Date()) {
    this.status = 'expired';
    return true;
  }
  return false;
};

module.exports = mongoose.model('Product', productSchema);