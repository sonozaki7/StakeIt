-- A promise can be about an exercise that the camera counts. The target is part of the title too, and the title is
-- what gets locked in on the chain.
alter table public.promises
    add column exercise text check (exercise in ('squat', 'pullup')),
    add column reps_target integer check (reps_target between 1 and 10000),
    add check ((exercise is null) = (reps_target is null));

-- One set, counted on the owner's phone. It is evidence for the judges, and decides nothing by itself.
alter table public.promise_evidence
    add column reps smallint check (reps between 1 and 1000),
    add column seconds smallint check (seconds between 1 and 3600),
    add column clip_path text,
    add check ((reps is null) = (seconds is null)),
    add check (clip_path is null or reps is not null),
    drop constraint promise_evidence_check,
    add constraint promise_evidence_not_empty check (note <> '' or photo_path is not null or reps is not null);

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
where id = 'progress-photos';
