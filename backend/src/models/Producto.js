const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const redondear = (valor, decimales = 2) => {
  const num = Number(valor || 0);
  const factor = 10 ** decimales;
  return Math.round((num + Number.EPSILON) * factor) / factor;
};

const Producto = sequelize.define(
  "Producto",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    forrajeriaId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    codigo: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    // Foto del producto: ruta servida por /api/imagenes-productos (migración aplicarImagenProducto.js).
    imagen:{type:DataTypes.STRING(255),allowNull:true},
    contenidoFisico:{type:DataTypes.DECIMAL(14,3),allowNull:true},
    unidadMedida:{type:DataTypes.STRING(60),allowNull:true},
    tipoEnvase:{type:DataTypes.STRING(60),allowNull:true},
    tipoComercial:{type:DataTypes.STRING(30),allowNull:false,defaultValue:'unidad'},
    unidadBase:{type:DataTypes.STRING(30),allowNull:true},
    controlEnvases:{type:DataTypes.BOOLEAN,allowNull:false,defaultValue:false},
    nombre: {
      type: DataTypes.STRING(200),
      allowNull: false
    },
    marca: {
      type: DataTypes.STRING(100),
      allowNull: true,
      defaultValue: ""
    },
    categoria: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: "General"
    },
    proveedorId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    unidadVenta: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: "unidad"
    },
    costo: {
      type: DataTypes.DECIMAL(14, 4),
      allowNull: false,
      defaultValue: 0
    },
    porcentajeGanancia: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 30.00
    },
    modoCalculoPrecio: {
      type: DataTypes.ENUM("recargo", "margen", "manual"),
      allowNull: false,
      defaultValue: "recargo"
    },
    precioVenta: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      defaultValue: 0
    },
    stock: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false,
      defaultValue: 0
    },
    stockMinimo: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false,
      defaultValue: 0
    },
    permiteDecimal: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    descripcion: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    activo: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    }
  },
  {
    tableName: "productos",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        unique: true,
        fields: ["forrajeriaId", "codigo"]
      },
      {
        fields: ["forrajeriaId", "categoria"]
      },
      {
        fields: ["forrajeriaId", "marca"]
      }
    ],
    hooks: {
      beforeSave: (producto) => {
        // Los movimientos de stock no deben recalcular precios ya confirmados.
        if (!producto.isNewRecord && !['costo', 'porcentajeGanancia', 'modoCalculoPrecio'].some(campo => producto.changed(campo))) return;
        const costo = Number(producto.costo || 0);
        const porcentaje = Number(producto.porcentajeGanancia || 0);

        if (producto.modoCalculoPrecio === "recargo") {
          // Fórmula: costo * (1 + recargo / 100)
          producto.precioVenta = redondear(costo * (1 + porcentaje / 100), 2);
        } else if (producto.modoCalculoPrecio === "margen") {
          // Fórmula: costo / (1 - margen / 100)
          if (porcentaje < 100) {
            producto.precioVenta = redondear(costo / (1 - porcentaje / 100), 2);
          }
        }
      }
    }
  }
);

module.exports = Producto;
