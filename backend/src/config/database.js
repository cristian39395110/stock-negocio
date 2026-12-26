const path = require("path");
const { Sequelize } = require("sequelize");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const dialect = process.env.DB_DIALECT || "mysql";

let sequelize;

if (dialect === "mysql") {
  sequelize = new Sequelize(
    process.env.DB_NAME || "forrajeria_saas",
    process.env.DB_USER || "root",
    process.env.DB_PASS || "",
    {
      host: process.env.DB_HOST || "127.0.0.1",
      port: parseInt(process.env.DB_PORT || "3307", 10),
      dialect: "mysql",
      logging: false,
      pool: {
        max: 15,
        min: 0,
        acquire: 30000,
        idle: 10000
      },
      define: {
        timestamps: true,
        underscored: false
      }
    }
  );
} else {
  const rutaBaseDatos = path.resolve(
    __dirname,
    "../../data",
    process.env.DB_STORAGE_FILENAME || "forrajeria_saas.sqlite"
  );

  sequelize = new Sequelize({
    dialect: "sqlite",
    storage: rutaBaseDatos,
    logging: false,
    define: {
      timestamps: true,
      underscored: false
    }
  });
}

module.exports = sequelize;
