-- A promise can be about public work on GitHub. The account and the target are part of the title too, and the title is
-- what gets locked in on the chain. The work itself is not stored: every visitor's browser gets it from GitHub.
alter table public.promises
    add column github_name text check (github_name ~* '^[a-z0-9]+(-[a-z0-9]+)*$' and length(github_name) <= 39),
    add column github_days smallint check (github_days between 1 and 31),
    add check ((github_name is null) = (github_days is null)),
    add check (exercise is null or github_name is null);
