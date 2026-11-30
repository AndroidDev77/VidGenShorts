// Input when another workflow (for example the review portal) calls the orchestrator.
const j = $input.first().json;
return [{ json: { action: j.action || 'new', production_id: j.production_id, short_id: j.short_id, notes: j.notes, input: j.input || {} } }];
