create table "public"."humans_custom_deleted" (
    "passportId" varchar(100) primary key,
    "firstName" text not null,
    "lastName" text not null,
    "age" integer,

    "deleted" boolean DEFAULT false NOT NULL,
    "_modified" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TRIGGER update_modified_datetime BEFORE UPDATE ON public.humans_custom_deleted FOR EACH ROW
EXECUTE FUNCTION extensions.moddatetime('_modified');

alter publication supabase_realtime add table "public"."humans_custom_deleted";

grant delete, insert, select, update on table "public"."humans_custom_deleted" to "anon";
grant delete, insert, select, update on table "public"."humans_custom_deleted" to "authenticated";
grant delete, insert, select, update on table "public"."humans_custom_deleted" to "service_role";
