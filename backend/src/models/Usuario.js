const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Usuario = sequelize.define(
  "Usuario",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    forrajeriaId: {
      type: DataTypes.INTEGER,
      allowNull: true // Null only for SaaS superadmin
    },
    nombre: {
      type: DataTypes.STRING(120),
      allowNull: false
    },
    usuario: {
      type: DataTypes.STRING(80),
      allowNull: false,
      unique: true
    },
    email: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    passwordHash: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    rol: {
      // promotor: vende el sistema a comercios (no pertenece a ningún negocio). Migración aplicarPromotores.js.
      type: DataTypes.ENUM("superadmin", "dueño", "vendedor", "promotor"),
      allowNull: false,
      defaultValue: "vendedor"
    },
    activo: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    // Pantallas con letra grande y pasos simples. Lo elige cada usuario o el dueño desde Equipo. Migración aplicarModoFacil.js.
    modoFacil: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    ultimoAcceso: {
      type: DataTypes.DATE,
      allowNull: true
    }
  },
  {
    tableName: "usuarios",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        unique: true,
        fields: ["usuario"]
      }
    ]
  }
);

module.exports = Usuario;
