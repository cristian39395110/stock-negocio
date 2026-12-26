const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const ImportacionDetalle = sequelize.define(
  "ImportacionDetalle",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    presentacionesCambio:{type:DataTypes.JSON,allowNull:true,get(){const v=this.getDataValue('presentacionesCambio');return typeof v==='string'?JSON.parse(v):v;}},
    forrajeriaId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    importacionId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    productoId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    filaNumero: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    codigo: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    nombre: {
      type: DataTypes.STRING(200),
      allowNull: true
    },
    marca: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    categoria: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    costoAnterior: {
      type: DataTypes.DECIMAL(14, 4),
      allowNull: true
    },
    costoNuevo: {
      type: DataTypes.DECIMAL(14, 4),
      allowNull: true
    },
    precioVentaAnterior: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true
    },
    precioVentaNuevo: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true
    },
    stockAnterior: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: true
    },
    stockNuevo: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: true
    },
    estadoFila: {
      type: DataTypes.ENUM("creado", "actualizado", "ignorado", "sin_coincidencia", "error"),
      allowNull: false,
      defaultValue: "creado"
    },
    mensajeError: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    puedeRevertir: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    }
  },
  {
    tableName: "importaciones_detalle",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "importacionId"]
      },
      {
        fields: ["forrajeriaId", "productoId"]
      }
    ]
  }
);

module.exports = ImportacionDetalle;
