const Product = require('../models/Product');
const Payment = require('../models/Payment');
const cloudinary = require('../config/cloudinary');

// Crear nuevo producto
exports.createProduct = async (req, res) => {
  try {
    const { title, description, price, currency, category, zone } = req.body;
    
    const productData = {
      title,
      description,
      price: parseFloat(price),
      currency,
      category,
      seller: req.session.user._id,
      location: {
        city: 'Santa Cruz',
        zone
      }
    };

    // Subir imágenes si existen
    if (req.files && req.files.length > 0) {
      productData.images = [];
      for (const file of req.files) {
        const result = await cloudinary.uploader.upload(file.path, {
          folder: 'marketplace/products'
        });
        productData.images.push({
          url: result.secure_url,
          public_id: result.public_id
        });
      }
    }

    const product = await Product.create(productData);
    
    // Programar verificación de expiración en 2 semanas
    setTimeout(async () => {
      const expiredProduct = await Product.findById(product._id);
      if (expiredProduct && expiredProduct.checkFreePeriod()) {
        await expiredProduct.save();
      }
    }, 14 * 24 * 60 * 60 * 1000);

    req.flash('success', 'Producto publicado exitosamente. Tienes 2 semanas gratis.');
    res.redirect('/dashboard/vendor');
  } catch (error) {
    console.error(error);
    req.flash('error', 'Error al publicar producto');
    res.redirect('/products/create');
  }
};

// Obtener todos los productos activos
exports.getProducts = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = 12;
    const skip = (page - 1) * limit;
    const category = req.query.category;
    const search = req.query.search;

    const query = { status: 'active' };
    
    if (category) {
      query.category = category;
    }
    
    if (search) {
      query.$text = { $search: search };
    }

    const products = await Product.find(query)
      .populate('seller', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Product.countDocuments(query);
    const totalPages = Math.ceil(total / limit);

    res.render('products/list', {
      products,
      currentPage: page,
      totalPages,
      category,
      search,
      user: req.session.user
    });
  } catch (error) {
    console.error(error);
    res.status(500).render('error', { 
      message: 'Error al cargar productos',
      user: req.session.user 
    });
  }
};

// Obtener producto por ID
exports.getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .populate('seller', 'name phone email');

    if (!product) {
      return res.status(404).render('error', {
        message: 'Producto no encontrado',
        user: req.session.user
      });
    }

    // Incrementar vistas
    product.views += 1;
    await product.save();

    // Verificar si ha expirado
    const isExpired = product.checkFreePeriod();
    if (isExpired) {
      await product.save();
    }

    res.render('products/details', {
      product,
      user: req.session.user,
      isSeller: req.session.user && req.session.user._id === product.seller._id.toString()
    });
  } catch (error) {
    console.error(error);
    res.status(500).render('error', {
      message: 'Error al cargar producto',
      user: req.session.user
    });
  }
};

// Eliminar producto
exports.deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    
    if (!product) {
      req.flash('error', 'Producto no encontrado');
      return res.redirect('/dashboard/vendor');
    }

    // Verificar que el usuario sea el vendedor
    if (product.seller.toString() !== req.session.user._id) {
      req.flash('error', 'No tienes permiso para eliminar este producto');
      return res.redirect('/dashboard/vendor');
    }

    // Eliminar imágenes de Cloudinary
    if (product.images.length > 0) {
      for (const image of product.images) {
        await cloudinary.uploader.destroy(image.public_id);
      }
    }

    await product.remove();
    req.flash('success', 'Producto eliminado exitosamente');
    res.redirect('/dashboard/vendor');
  } catch (error) {
    console.error(error);
    req.flash('error', 'Error al eliminar producto');
    res.redirect('/dashboard/vendor');
  }
};

// Procesar pago para mantener publicación
exports.processPayment = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    
    if (!product) {
      req.flash('error', 'Producto no encontrado');
      return res.redirect('/dashboard/vendor');
    }

    // Crear registro de pago
    const payment = await Payment.create({
      product: product._id,
      seller: req.session.user._id,
      amount: 30,
      currency: 'BS',
      paymentMethod: req.body.paymentMethod,
      status: 'pending'
    });

    // Redirigir según método de pago
    if (req.body.paymentMethod === 'qr') {
      // Mostrar QR para pago
      res.render('payments/qr', {
        payment,
        product,
        user: req.session.user
      });
    } else if (req.body.paymentMethod === 'transferencia') {
      // Mostrar datos para transferencia
      res.render('payments/transfer', {
        payment,
        product,
        user: req.session.user
      });
    } else {
      // Pago en efectivo
      res.render('payments/cash', {
        payment,
        product,
        user: req.session.user
      });
    }
  } catch (error) {
    console.error(error);
    req.flash('error', 'Error al procesar pago');
    res.redirect(`/products/${req.params.id}`);
  }
};

// Confirmar pago
exports.confirmPayment = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.paymentId);
    
    if (!payment) {
      req.flash('error', 'Pago no encontrado');
      return res.redirect('/dashboard/vendor');
    }

    // Actualizar estado del pago
    payment.status = 'completed';
    payment.paymentDate = new Date();
    
    // Subir comprobante si existe
    if (req.file) {
      const result = await cloudinary.uploader.upload(req.file.path, {
        folder: 'marketplace/receipts'
      });
      payment.receiptImage = {
        url: result.secure_url,
        public_id: result.public_id
      };
    }

    await payment.save();

    // Actualizar producto
    const product = await Product.findById(payment.product);
    product.status = 'paid';
    product.isFree = false;
    product.paymentDate = new Date();
    await product.save();

    req.flash('success', 'Pago confirmado. Tu publicación está activa por 30 días más.');
    res.redirect('/dashboard/vendor');
  } catch (error) {
    console.error(error);
    req.flash('error', 'Error al confirmar pago');
    res.redirect('/dashboard/vendor');
  }
};