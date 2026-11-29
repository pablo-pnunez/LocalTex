-- Roles globales, desactivación de cuentas, ajustes de la instalación y cuotas.

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('user', 'admin');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'user',
ADD COLUMN "disabledAt" TIMESTAMP(3),
ADD COLUMN "maxProjects" INTEGER,
ADD COLUMN "maxStorageMb" INTEGER,
ADD COLUMN "maxConcurrentCompiles" INTEGER,
ADD COLUMN "maxCompileSeconds" INTEGER;

-- CreateTable
CREATE TABLE "instance_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "defaultMaxProjects" INTEGER,
    "defaultMaxStorageMb" INTEGER,
    "defaultMaxConcurrentCompiles" INTEGER,
    "defaultMaxCompileSeconds" INTEGER,

    CONSTRAINT "instance_settings_pkey" PRIMARY KEY ("id")
);
