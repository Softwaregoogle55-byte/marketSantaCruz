const express = require('express');
const session = require('express-session');
const path = require('path');
const { engine } = require('express-handlebars');
const dotenv = require('dotenv');
const connectDB = require('./config/database');

// Configurar variables de entorno
dotenv.config();

// Conectar a la base de datos
connectDB();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));

// Configurar sesiones
app.use(session({
  secret: process.env.SESSION_SECRET || 'marketplace-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: process.env.NODE_ENV === 'production' }
}));

// Configurar Handlebars
app.engine('handlebars', engine({
  defaultLayout: 'main',
  layoutsDir: path.join(__dirname, '../views/layouts'),
  partialsDir: path.join(__dirname, '../views/partials')
}));
app.set('view engine', 'handlebars');
app.set('views', path.join(__dirname, '../views'));

// Rutas
app.use('/', require('./routes/authRoutes'));
app.use('/products', require('./routes/productRoutes'));
app.use('/payments', require('./routes/paymentRoutes'));

// Ruta principal
app.get('/', (req, res) => {
  res.render('home', { 
    title: 'Marketplace Santa Cruz',
    user: req.session.user 
  });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});