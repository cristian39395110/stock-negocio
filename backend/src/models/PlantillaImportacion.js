const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const PlantillaImportacion = sequelize.define(
  "PlantillaImportacion",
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
    proveedorId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    nombre: {
      type: DataTypes.STRING(150),
      allowNull: false
    },
    hojaExcel: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: "0"
    },
    filaInicioEncabezados: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1
    },
    filaInicioDatos: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 2
    },
    mapeoColumnas: {
      type: DataTypes.JSON,
      allowNull: false,
      get(){const v=this.getDataValue('mapeoColumnas');return typeof v==='string'?JSON.parse(v):v;}
    },
    configuracionComercial:{type:DataTypes.JSON,allowNull:true,get(){const v=this.getDataValue('configuracionComercial');return typeof v==='string'?JSON.parse(v):v;}},
    incluyeImpuestos: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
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
      defaultValue: 40.00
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
    accionNoEncontrado: {
      type: DataTypes.ENUM("crear", "ignorar"),
      allowNull: false,
      defaultValue: "crear"
    }
  },
  {
    tableName: "plantillas_importacion",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "proveedorId"]
      }
    ]
  }
);

module.exports = PlantillaImportacion;
