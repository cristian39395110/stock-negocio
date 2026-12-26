const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const MovimientoCaja = sequelize.define(
  "MovimientoCaja",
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
    cajaId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    usuarioId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    tipo: {
      type: DataTypes.ENUM("ingreso", "egreso"),
      allowNull: false
    },
    medioPago: {
      type: DataTypes.ENUM("efectivo", "transferencia", "billetera_virtual"),
      allowNull: false,
      defaultValue: "efectivo"
    },
    monto: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    motivo: {
      type: DataTypes.STRING(255),
      allowNull: false
    }
  },
  {
    tableName: "movimientos_caja",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "cajaId"]
      }
    ]
  }
);

module.exports = MovimientoCaja;
