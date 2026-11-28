-- Owner-only flag: hide a template from the Create/Edit template dropdown.
ALTER TABLE meetup_templates
    ADD COLUMN IF NOT EXISTS template_hidden BOOLEAN NOT NULL DEFAULT FALSE;
