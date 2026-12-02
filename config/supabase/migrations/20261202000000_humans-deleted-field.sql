create table "public"."humans_deleted_field" (
    "passportId" text primary key,
    "firstName" text not null,
    "lastName" text not null,
    "age" integer,

    "deleted" boolean DEFAULT false NOT NULL,
    "_modified" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TRIGGER update_modified_datetime BEFORE UPDATE ON public.humans_deleted_field FOR EACH ROW
EXECUTE FUNCTION extensions.moddatetime('_modified');

alter publication supabase_realtime add table "public"."humans_deleted_field";

grant delete on table "public"."humans_deleted_field" to "anon";

grant insert on table "public"."humans_deleted_field" to "anon";

grant references on table "public"."humans_deleted_field" to "anon";

grant select on table "public"."humans_deleted_field" to "anon";

grant trigger on table "public"."humans_deleted_field" to "anon";

grant truncate on table "public"."humans_deleted_field" to "anon";

grant update on table "public"."humans_deleted_field" to "anon";

grant delete on table "public"."humans_deleted_field" to "authenticated";

grant insert on table "public"."humans_deleted_field" to "authenticated";

grant references on table "public"."humans_deleted_field" to "authenticated";

grant select on table "public"."humans_deleted_field" to "authenticated";

grant trigger on table "public"."humans_deleted_field" to "authenticated";

grant truncate on table "public"."humans_deleted_field" to "authenticated";

grant update on table "public"."humans_deleted_field" to "authenticated";

grant delete on table "public"."humans_deleted_field" to "service_role";

grant insert on table "public"."humans_deleted_field" to "service_role";

grant references on table "public"."humans_deleted_field" to "service_role";

grant select on table "public"."humans_deleted_field" to "service_role";

grant trigger on table "public"."humans_deleted_field" to "service_role";

grant truncate on table "public"."humans_deleted_field" to "service_role";

grant update on table "public"."humans_deleted_field" to "service_role";
