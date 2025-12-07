// app.js - Aplicación Principal Marketplace Santa Cruz
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const MongoStore = require('connect-mongodb-session')(session);
const flash = require('connect-flash');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
require('dotenv').config();

// Importar rutas
const authRoutes = require('./routes/auth');
const productRoutes = require('./routes/products');
const paymentRoutes = require('./routes/payments');
const userRoutes = require('./routes/users');
const apiRoutes = require('./routes/api');

// Importar modelos
const Product = require('./models/Product');
const User = require('./models/User');
const Payment = require('./models/Payment');

// Configuración de la aplicación
const app = express();
const PORT = process.env.PORT || 3000;

// Configuración de MongoDB
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/marketplace_santacruz';

// Conectar a MongoDB
mongoose.connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
})
.then(() => console.log('✅ MongoDB conectado exitosamente'))
.catch(err => console.error('❌ Error conectando a MongoDB:', err));

// Configuración de sesiones con MongoDB
const sessionStore = new MongoStore({
    uri: MONGODB_URI,
    collection: 'sessions'
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Configurar sesiones
app.use(session({
    secret: process.env.SESSION_SECRET || 'marketplace-santacruz-secret-key-2023',
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24 * 7, // 1 semana
        secure: process.env.NODE_ENV === 'production'
    }
}));

// Flash messages
app.use(flash());

// Configurar motor de vistas EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middleware global - Pasar variables a todas las vistas
app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    res.locals.success_msg = req.flash('success');
    res.locals.error_msg = req.flash('error');
    res.locals.info_msg = req.flash('info');
    res.locals.warning_msg = req.flash('warning');
    next();
});

// Middleware de autenticación
const isAuthenticated = (req, res, next) => {
    if (req.session.user) {
        return next();
    }
    req.flash('error', 'Debes iniciar sesión para acceder a esta página');
    res.redirect('/login');
};

const isVendor = (req, res, next) => {
    if (req.session.user && req.session.user.role === 'vendor') {
        return next();
    }
    req.flash('error', 'Acceso restringido a vendedores');
    res.redirect('/');
};

// Configuración de multer para subida de imágenes
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadPath = path.join(__dirname, 'public/uploads');
        // Crear directorio si no existe
        if (!fs.existsSync(uploadPath)) {
            fs.mkdirSync(uploadPath, { recursive: true });
        }
        cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
        const uniqueName = Date.now() + '-' + Math.round(Math.random() * 1E9) + path.extname(file.originalname);
        cb(null, uniqueName);
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 5 * 1024 * 1024 // 5MB
    },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (extname && mimetype) {
            return cb(null, true);
        } else {
            cb(new Error('Solo se permiten imágenes (jpeg, jpg, png, gif)'));
        }
    }
});

// RUTAS PRINCIPALES

// Página de inicio
app.get('/', async (req, res) => {
    try {
        // Obtener productos destacados
        const featuredProducts = await Product.find({ status: 'active' })
            .sort({ createdAt: -1 })
            .limit(8)
            .populate('seller', 'name rating');

        // Obtener categorías
        const categories = await Product.aggregate([
            { $match: { status: 'active' } },
            { $group: { _id: '$category', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 6 }
        ]);

        // Contadores generales
        const totalProducts = await Product.countDocuments({ status: 'active' });
        const totalVendors = await User.countDocuments({ role: 'vendor' });
        const recentSales = await Payment.countDocuments({ 
            status: 'completed',
            paymentDate: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } // Últimos 30 días
        });

        res.render('index', {
            title: 'Marketplace Santa Cruz - Compra y Vende en Bolivia',
            featuredProducts,
            categories,
            stats: {
                products: totalProducts,
                vendors: totalVendors,
                sales: recentSales
            },
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando página principal:', error);
        res.status(500).render('error', {
            title: 'Error',
            message: 'Error al cargar la página principal',
            user: req.session.user
        });
    }
});

// Página de productos
app.get('/products', async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 12;
        const skip = (page - 1) * limit;
        
        // Filtros
        const filters = { status: 'active' };
        
        if (req.query.category) {
            filters.category = req.query.category;
        }
        
        if (req.query.search) {
            filters.$text = { $search: req.query.search };
        }
        
        if (req.query.minPrice || req.query.maxPrice) {
            filters.price = {};
            if (req.query.minPrice) filters.price.$gte = parseFloat(req.query.minPrice);
            if (req.query.maxPrice) filters.price.$lte = parseFloat(req.query.maxPrice);
        }
        
        if (req.query.location) {
            filters['location.city'] = 'Santa Cruz';
            filters['location.zone'] = req.query.location;
        }

        // Ordenamiento
        let sort = { createdAt: -1 };
        switch (req.query.sort) {
            case 'price-low':
                sort = { price: 1 };
                break;
            case 'price-high':
                sort = { price: -1 };
                break;
            case 'popular':
                sort = { views: -1 };
                break;
        }

        // Consultar productos
        const products = await Product.find(filters)
            .sort(sort)
            .skip(skip)
            .limit(limit)
            .populate('seller', 'name rating');

        const totalProducts = await Product.countDocuments(filters);
        const totalPages = Math.ceil(totalProducts / limit);

        // Obtener categorías para filtros
        const categories = await Product.distinct('category');

        res.render('products', {
            title: 'Productos - Marketplace Santa Cruz',
            products,
            currentPage: page,
            totalPages,
            totalProducts,
            categories,
            filters: req.query,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando productos:', error);
        res.status(500).render('error', {
            title: 'Error',
            message: 'Error al cargar productos',
            user: req.session.user
        });
    }
});

// Detalle de producto
app.get('/product/:id', async (req, res) => {
    try {
        const product = await Product.findById(req.params.id)
            .populate('seller', 'name email phone rating totalSales createdAt');

        if (!product) {
            req.flash('error', 'Producto no encontrado');
            return res.redirect('/products');
        }

        // Incrementar vistas
        product.views += 1;
        await product.save();

        // Verificar si el período gratuito ha expirado
        if (product.isFree && new Date() > product.freePeriodEnd) {
            product.status = 'expired';
            await product.save();
        }

        // Obtener productos similares
        const similarProducts = await Product.find({
            _id: { $ne: product._id },
            category: product.category,
            status: 'active'
        })
        .limit(4)
        .populate('seller', 'name');

        const isOwner = req.session.user && 
                       req.session.user._id === product.seller._id.toString();

        res.render('product-detail', {
            title: `${product.title} - Marketplace Santa Cruz`,
            product,
            similarProducts,
            isOwner,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando producto:', error);
        req.flash('error', 'Error al cargar el producto');
        res.redirect('/products');
    }
});

// Página de publicación de producto
app.get('/publish', isAuthenticated, (req, res) => {
    res.render('publish', {
        title: 'Publicar Producto - Marketplace Santa Cruz',
        user: req.session.user
    });
});

// Procesar publicación de producto
app.post('/publish', isAuthenticated, upload.array('images', 5), async (req, res) => {
    try {
        const { title, description, price, category, condition, location, negotiable } = req.body;
        
        // Validaciones básicas
        if (!title || !description || !price || !category) {
            req.flash('error', 'Por favor completa todos los campos requeridos');
            return res.redirect('/publish');
        }

        // Procesar imágenes
        const images = [];
        if (req.files && req.files.length > 0) {
            req.files.forEach(file => {
                images.push({
                    url: `/uploads/${file.filename}`,
                    filename: file.filename,
                    path: file.path
                });
            });
        }

        // Calcular fecha de expiración (14 días desde ahora)
        const freePeriodEnd = new Date();
        freePeriodEnd.setDate(freePeriodEnd.getDate() + 14);

        // Crear producto
        const newProduct = new Product({
            title,
            description,
            price: parseFloat(price),
            currency: 'Bs',
            category,
            condition: condition || 'good',
            location: {
                city: 'Santa Cruz',
                zone: location || 'Centro'
            },
            images,
            seller: req.session.user._id,
            negotiable: negotiable === 'on',
            isFree: true,
            freePeriodEnd,
            status: 'active',
            views: 0
        });

        await newProduct.save();

        // Actualizar contador de productos del usuario
        await User.findByIdAndUpdate(req.session.user._id, {
            $inc: { productCount: 1 }
        });

        req.flash('success', '¡Producto publicado exitosamente! Tienes 14 días gratis.');
        res.redirect('/dashboard');
    } catch (error) {
        console.error('Error publicando producto:', error);
        req.flash('error', 'Error al publicar el producto');
        res.redirect('/publish');
    }
});

// Dashboard del usuario
app.get('/dashboard', isAuthenticated, async (req, res) => {
    try {
        const user = await User.findById(req.session.user._id);
        
        // Obtener productos del usuario
        const userProducts = await Product.find({ seller: req.session.user._id })
            .sort({ createdAt: -1 })
            .limit(10);

        // Estadísticas del usuario
        const stats = {
            totalProducts: await Product.countDocuments({ seller: req.session.user._id }),
            activeProducts: await Product.countDocuments({ 
                seller: req.session.user._id, 
                status: 'active' 
            }),
            expiringSoon: await Product.countDocuments({
                seller: req.session.user._id,
                isFree: true,
                freePeriodEnd: { 
                    $gte: new Date(),
                    $lte: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000) // 3 días
                }
            }),
            totalViews: await Product.aggregate([
                { $match: { seller: mongoose.Types.ObjectId(req.session.user._id) } },
                { $group: { _id: null, totalViews: { $sum: '$views' } } }
            ]).then(result => result[0]?.totalViews || 0)
        };

        // Pagos pendientes
        const pendingPayments = await Payment.find({
            seller: req.session.user._id,
            status: 'pending'
        }).populate('product', 'title');

        res.render('dashboard', {
            title: 'Dashboard - Marketplace Santa Cruz',
            user,
            products: userProducts,
            stats,
            pendingPayments,
            currentUser: req.session.user
        });
    } catch (error) {
        console.error('Error cargando dashboard:', error);
        req.flash('error', 'Error al cargar el dashboard');
        res.redirect('/');
    }
});

// Perfil de usuario
app.get('/profile/:id?', async (req, res) => {
    try {
        const userId = req.params.id || (req.session.user ? req.session.user._id : null);
        
        if (!userId) {
            req.flash('error', 'Usuario no encontrado');
            return res.redirect('/');
        }

        const user = await User.findById(userId).select('-password');
        
        if (!user) {
            req.flash('error', 'Usuario no encontrado');
            return res.redirect('/');
        }

        // Obtener productos del usuario
        const userProducts = await Product.find({
            seller: userId,
            status: 'active'
        }).limit(12);

        // Estadísticas del vendedor
        const sellerStats = {
            totalProducts: await Product.countDocuments({ seller: userId }),
            totalSales: user.totalSales || 0,
            rating: user.rating || 0,
            memberSince: user.createdAt
        };

        const isOwnProfile = req.session.user && 
                           req.session.user._id === userId.toString();

        res.render('profile', {
            title: `${user.name} - Perfil`,
            profileUser: user,
            userProducts,
            sellerStats,
            isOwnProfile,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando perfil:', error);
        req.flash('error', 'Error al cargar el perfil');
        res.redirect('/');
    }
});

// Editar perfil
app.get('/profile/edit', isAuthenticated, async (req, res) => {
    try {
        const user = await User.findById(req.session.user._id).select('-password');
        res.render('profile-edit', {
            title: 'Editar Perfil - Marketplace Santa Cruz',
            user,
            currentUser: req.session.user
        });
    } catch (error) {
        console.error('Error cargando edición de perfil:', error);
        req.flash('error', 'Error al cargar la página de edición');
        res.redirect('/profile');
    }
});

// Actualizar perfil
app.post('/profile/update', isAuthenticated, upload.single('avatar'), async (req, res) => {
    try {
        const { name, email, phone, location, bio } = req.body;
        
        const updateData = {
            name,
            email,
            phone,
            location: location || 'Santa Cruz',
            bio
        };

        // Procesar avatar si se subió
        if (req.file) {
            updateData.avatar = `/uploads/${req.file.filename}`;
            
            // Eliminar avatar anterior si existe
            const user = await User.findById(req.session.user._id);
            if (user.avatar && user.avatar !== '/uploads/default-avatar.png') {
                const oldAvatarPath = path.join(__dirname, 'public', user.avatar);
                if (fs.existsSync(oldAvatarPath)) {
                    fs.unlinkSync(oldAvatarPath);
                }
            }
        }

        await User.findByIdAndUpdate(req.session.user._id, updateData);

        // Actualizar sesión
        const updatedUser = await User.findById(req.session.user._id).select('-password');
        req.session.user = updatedUser;

        req.flash('success', 'Perfil actualizado exitosamente');
        res.redirect('/profile');
    } catch (error) {
        console.error('Error actualizando perfil:', error);
        req.flash('error', 'Error al actualizar el perfil');
        res.redirect('/profile/edit');
    }
});

// Página de pagos
app.get('/payments', isAuthenticated, async (req, res) => {
    try {
        const payments = await Payment.find({ seller: req.session.user._id })
            .sort({ createdAt: -1 })
            .populate('product', 'title')
            .limit(20);

        // Productos que necesitan pago
        const productsNeedingPayment = await Product.find({
            seller: req.session.user._id,
            $or: [
                { status: 'expired' },
                { 
                    isFree: true,
                    freePeriodEnd: { $lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) } // Expira en 7 días
                }
            ]
        });

        res.render('payments', {
            title: 'Pagos - Marketplace Santa Cruz',
            payments,
            productsNeedingPayment,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando pagos:', error);
        req.flash('error', 'Error al cargar la página de pagos');
        res.redirect('/dashboard');
    }
});

// Procesar pago
app.post('/payment/process/:productId', isAuthenticated, async (req, res) => {
    try {
        const { paymentMethod, transactionId } = req.body;
        const productId = req.params.productId;

        const product = await Product.findById(productId);
        
        if (!product) {
            req.flash('error', 'Producto no encontrado');
            return res.redirect('/dashboard');
        }

        // Verificar que el producto pertenezca al usuario
        if (product.seller.toString() !== req.session.user._id) {
            req.flash('error', 'No tienes permiso para pagar este producto');
            return res.redirect('/dashboard');
        }

        // Crear registro de pago
        const newPayment = new Payment({
            product: productId,
            seller: req.session.user._id,
            amount: 30, // 30 Bs. fijo
            currency: 'Bs',
            paymentMethod,
            transactionId,
            status: 'pending',
            paymentDate: new Date(),
            expirationDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 días
        });

        await newPayment.save();

        // Actualizar producto
        product.status = 'paid';
        product.isFree = false;
        product.paymentDate = new Date();
        await product.save();

        req.flash('success', 'Pago procesado exitosamente. Tu producto estará activo por 30 días más.');
        res.redirect('/dashboard');
    } catch (error) {
        console.error('Error procesando pago:', error);
        req.flash('error', 'Error al procesar el pago');
        res.redirect('/payments');
    }
});

// Contactar vendedor
app.post('/contact/:productId', async (req, res) => {
    try {
        const { message, contactMethod } = req.body;
        const productId = req.params.productId;

        const product = await Product.findById(productId).populate('seller');
        
        if (!product) {
            req.flash('error', 'Producto no encontrado');
            return res.redirect('back');
        }

        // Aquí normalmente enviarías un email o notificación al vendedor
        // Por ahora, solo registramos en consola
        console.log('📧 Nuevo mensaje de contacto:');
        console.log('Producto:', product.title);
        console.log('Vendedor:', product.seller.email);
        console.log('Método de contacto:', contactMethod);
        console.log('Mensaje:', message);
        console.log('De:', req.session.user ? req.session.user.email : 'Anónimo');

        req.flash('success', 'Mensaje enviado al vendedor. Te contactará pronto.');
        res.redirect(`/product/${productId}`);
    } catch (error) {
        console.error('Error enviando mensaje:', error);
        req.flash('error', 'Error al enviar el mensaje');
        res.redirect('back');
    }
});

// Eliminar producto
app.post('/product/delete/:id', isAuthenticated, async (req, res) => {
    try {
        const product = await Product.findById(req.params.id);
        
        if (!product) {
            req.flash('error', 'Producto no encontrado');
            return res.redirect('/dashboard');
        }

        // Verificar que el usuario sea el vendedor
        if (product.seller.toString() !== req.session.user._id) {
            req.flash('error', 'No tienes permiso para eliminar este producto');
            return res.redirect('/dashboard');
        }

        // Eliminar imágenes del servidor
        if (product.images && product.images.length > 0) {
            product.images.forEach(image => {
                const imagePath = path.join(__dirname, 'public', image.url);
                if (fs.existsSync(imagePath)) {
                    fs.unlinkSync(imagePath);
                }
            });
        }

        // Eliminar producto
        await Product.findByIdAndDelete(req.params.id);

        // Actualizar contador del usuario
        await User.findByIdAndUpdate(req.session.user._id, {
            $inc: { productCount: -1 }
        });

        req.flash('success', 'Producto eliminado exitosamente');
        res.redirect('/dashboard');
    } catch (error) {
        console.error('Error eliminando producto:', error);
        req.flash('error', 'Error al eliminar el producto');
        res.redirect('/dashboard');
    }
});

// Marcar producto como vendido
app.post('/product/sold/:id', isAuthenticated, async (req, res) => {
    try {
        const product = await Product.findById(req.params.id);
        
        if (!product) {
            req.flash('error', 'Producto no encontrado');
            return res.redirect('/dashboard');
        }

        // Verificar que el usuario sea el vendedor
        if (product.seller.toString() !== req.session.user._id) {
            req.flash('error', 'No tienes permiso para marcar este producto como vendido');
            return res.redirect('/dashboard');
        }

        // Marcar como vendido
        product.status = 'sold';
        await product.save();

        // Actualizar estadísticas del vendedor
        await User.findByIdAndUpdate(req.session.user._id, {
            $inc: { totalSales: 1 }
        });

        req.flash('success', 'Producto marcado como vendido');
        res.redirect('/dashboard');
    } catch (error) {
        console.error('Error marcando producto como vendido:', error);
        req.flash('error', 'Error al marcar el producto como vendido');
        res.redirect('/dashboard');
    }
});

// API de productos (para AJAX)
app.get('/api/products', async (req, res) => {
    try {
        const { category, search, page = 1, limit = 12 } = req.query;
        
        const filters = { status: 'active' };
        
        if (category && category !== 'all') {
            filters.category = category;
        }
        
        if (search) {
            filters.$text = { $search: search };
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);
        
        const products = await Product.find(filters)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit))
            .populate('seller', 'name rating')
            .lean();

        const total = await Product.countDocuments(filters);

        res.json({
            success: true,
            products,
            total,
            page: parseInt(page),
            pages: Math.ceil(total / parseInt(limit))
        });
    } catch (error) {
        console.error('Error en API de productos:', error);
        res.status(500).json({
            success: false,
            message: 'Error al obtener productos'
        });
    }
});

// API para estadísticas
app.get('/api/stats', async (req, res) => {
    try {
        const totalProducts = await Product.countDocuments({ status: 'active' });
        const totalVendors = await User.countDocuments({ role: 'vendor' });
        const recentProducts = await Product.countDocuments({
            createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
        });

        res.json({
            success: true,
            stats: {
                products: totalProducts,
                vendors: totalVendors,
                recentProducts
            }
        });
    } catch (error) {
        console.error('Error en API de estadísticas:', error);
        res.status(500).json({
            success: false,
            message: 'Error al obtener estadísticas'
        });
    }
});

// Buscar productos
app.get('/search', async (req, res) => {
    try {
        const query = req.query.q;
        const page = parseInt(req.query.page) || 1;
        const limit = 12;
        const skip = (page - 1) * limit;

        let products = [];
        let total = 0;

        if (query) {
            // Búsqueda por texto
            products = await Product.find({
                $text: { $search: query },
                status: 'active'
            })
            .sort({ score: { $meta: "textScore" } })
            .skip(skip)
            .limit(limit)
            .populate('seller', 'name rating');

            total = await Product.countDocuments({
                $text: { $search: query },
                status: 'active'
            });
        } else {
            // Si no hay query, mostrar productos recientes
            products = await Product.find({ status: 'active' })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate('seller', 'name rating');

            total = await Product.countDocuments({ status: 'active' });
        }

        res.render('search', {
            title: `Resultados de búsqueda: ${query || 'Todos los productos'}`,
            products,
            query,
            currentPage: page,
            totalPages: Math.ceil(total / limit),
            totalResults: total,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error en búsqueda:', error);
        res.status(500).render('error', {
            title: 'Error en búsqueda',
            message: 'Error al realizar la búsqueda',
            user: req.session.user
        });
    }
});

// Página de categorías
app.get('/categories', async (req, res) => {
    try {
        // Obtener todas las categorías con conteo
        const categories = await Product.aggregate([
            { $match: { status: 'active' } },
            { $group: { 
                _id: '$category', 
                count: { $sum: 1 },
                avgPrice: { $avg: '$price' }
            } },
            { $sort: { count: -1 } }
        ]);

        res.render('categories', {
            title: 'Categorías - Marketplace Santa Cruz',
            categories,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando categorías:', error);
        res.status(500).render('error', {
            title: 'Error',
            message: 'Error al cargar categorías',
            user: req.session.user
        });
    }
});

// Productos por categoría
app.get('/category/:category', async (req, res) => {
    try {
        const category = req.params.category;
        const page = parseInt(req.query.page) || 1;
        const limit = 12;
        const skip = (page - 1) * limit;

        const products = await Product.find({
            category: category,
            status: 'active'
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('seller', 'name rating');

        const total = await Product.countDocuments({
            category: category,
            status: 'active'
        });

        res.render('category-products', {
            title: `${category} - Marketplace Santa Cruz`,
            category,
            products,
            currentPage: page,
            totalPages: Math.ceil(total / limit),
            totalProducts: total,
            user: req.session.user
        });
    } catch (error) {
        console.error('Error cargando categoría:', error);
        req.flash('error', 'Error al cargar la categoría');
        res.redirect('/categories');
    }
});

// Términos y condiciones
app.get('/terms', (req, res) => {
    res.render('terms', {
        title: 'Términos y Condiciones - Marketplace Santa Cruz',
        user: req.session.user
    });
});

// Política de privacidad
app.get('/privacy', (req, res) => {
    res.render('privacy', {
        title: 'Política de Privacidad - Marketplace Santa Cruz',
        user: req.session.user
    });
});

// Contacto
app.get('/contact', (req, res) => {
    res.render('contact', {
        title: 'Contacto - Marketplace Santa Cruz',
        user: req.session.user
    });
});

// Enviar mensaje de contacto
app.post('/contact', async (req, res) => {
    try {
        const { name, email, subject, message } = req.body;
        
        // Aquí normalmente enviarías un email
        console.log('📧 Mensaje de contacto del sitio:');
        console.log('De:', name, `<${email}>`);
        console.log('Asunto:', subject);
        console.log('Mensaje:', message);

        req.flash('success', 'Mensaje enviado. Te contactaremos pronto.');
        res.redirect('/contact');
    } catch (error) {
        console.error('Error enviando mensaje de contacto:', error);
        req.flash('error', 'Error al enviar el mensaje');
        res.redirect('/contact');
    }
});

// Página 404
app.use((req, res) => {
    res.status(404).render('404', {
        title: 'Página no encontrada - Marketplace Santa Cruz',
        user: req.session.user
    });
});

// Manejo de errores global
app.use((err, req, res, next) => {
    console.error('Error global:', err);
    
    // Si es error de multer (subida de archivos)
    if (err instanceof multer.MulterError) {
        req.flash('error', `Error al subir archivo: ${err.message}`);
        return res.redirect('back');
    }
    
    res.status(500).render('error', {
        title: 'Error del servidor',
        message: 'Ha ocurrido un error inesperado. Por favor, intenta nuevamente.',
        user: req.session.user
    });
});

// Tarea programada para verificar productos expirados
const checkExpiredProducts = async () => {
    try {
        const expiredProducts = await Product.find({
            isFree: true,
            freePeriodEnd: { $lte: new Date() },
            status: 'active'
        });

        for (const product of expiredProducts) {
            product.status = 'expired';
            await product.save();
            console.log(`Producto ${product._id} marcado como expirado`);
        }

        console.log(`Verificación completada: ${expiredProducts.length} productos expirados`);
    } catch (error) {
        console.error('Error verificando productos expirados:', error);
    }
};

// Ejecutar verificación cada hora
setInterval(checkExpiredProducts, 60 * 60 * 1000);

// Ejecutar al inicio
checkExpiredProducts();

// Usar rutas importadas
app.use('/auth', authRoutes);
app.use('/api/v1', apiRoutes);

// Iniciar servidor
app.listen(PORT, () => {
    console.log(`🚀 Servidor Marketplace Santa Cruz corriendo en:`);
    console.log(`   Local: http://localhost:${PORT}`);
    console.log(`   Network: http://${require('os').networkInterfaces().eth0?.[0]?.address || 'localhost'}:${PORT}`);
    console.log(`\n📊 Estadísticas iniciales:`);
    console.log(`   Puerto: ${PORT}`);
    console.log(`   Entorno: ${process.env.NODE_ENV || 'development'}`);
    console.log(`   MongoDB: ${MONGODB_URI}`);
    console.log(`\n✅ Marketplace listo para usar!`);
});

// Manejo de cierre elegante
process.on('SIGINT', async () => {
    console.log('\n👋 Cerrando servidor Marketplace...');
    
    try {
        await mongoose.connection.close();
        console.log('✅ Conexión a MongoDB cerrada');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error cerrando MongoDB:', error);
        process.exit(1);
    }
});

module.exports = app;