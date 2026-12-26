const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Importacion = sequelize.define(
  "Importacion",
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
    usuarioId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    proveedorId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    nombreArchivo: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    formato: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "excel"
    },
    hoja: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    tipoAccion: {
      type: DataTypes.ENUM("cargar_nuevos", "actualizar_existentes", "importar_nuevos_y_actualizar"),
      allowNull: false
    },
    tipoPrecioArchivo: {
      type: DataTypes.ENUM("costo", "precio_venta"),
      allowNull: false,
      defaultValue: "costo"
    },
    modoCalculo: {
      type: DataTypes.ENUM("directo", "recargo", "margen"),
      allowNull: false,
      defaultValue: "recargo"
    },
    porcentajeRegla: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0
    },
    redondeoTipo: {
      type: DataTypes.ENUM("sin_redondeo", "10", "50", "100", "500", "1000"),
      allowNull: false,
      defaultValue: "sin_redondeo"
    },
    redondeoDireccion: {
      type: DataTypes.ENUM("cercano", "arriba", "abajo"),
      allowNull: false,
      defaultValue: "cercano"
    },
    totalFilas: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    productosCreados: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    productosActualizados: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    productosSinCoincidencia: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    filasConError: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    estado: {
      type: DataTypes.ENUM("procesada", "revertida"),
      allowNull: false,
      defaultValue: "procesada"
    },
    revertidaPorUsuarioId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    fechaReversion: {
      type: DataTypes.DATE,
      allowNull: true
    }
  },
  {
    tableName: "importaciones",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "createdAt"]
      }
    ]
  }
);

module.exports = Importacion;
