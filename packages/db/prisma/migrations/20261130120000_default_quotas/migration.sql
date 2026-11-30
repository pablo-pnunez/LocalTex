-- Cuotas por defecto activas: 10 proyectos y 200 MB por usuario. Se aplican a
-- toda cuenta sin cuota propia. Respeta los valores que ya hubiera fijado un
-- administrador; solo rellena los que estaban vacíos.
INSERT INTO "instance_settings" ("id", "updatedAt", "defaultMaxProjects", "defaultMaxStorageMb")
VALUES (1, CURRENT_TIMESTAMP, 10, 200)
ON CONFLICT ("id") DO UPDATE SET
    "defaultMaxProjects" = COALESCE("instance_settings"."defaultMaxProjects", EXCLUDED."defaultMaxProjects"),
    "defaultMaxStorageMb" = COALESCE("instance_settings"."defaultMaxStorageMb", EXCLUDED."defaultMaxStorageMb"),
    "updatedAt" = CURRENT_TIMESTAMP;
