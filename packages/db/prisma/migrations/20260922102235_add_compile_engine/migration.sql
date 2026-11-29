-- CreateEnum
CREATE TYPE "CompileEngine" AS ENUM ('pdflatex', 'xelatex', 'lualatex');

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "compileEngine" "CompileEngine" NOT NULL DEFAULT 'pdflatex';
