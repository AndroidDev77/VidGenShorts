const d = $('Apply Decision').first().json;
return [{ json: { action: 'regenerate', production_id: d.job.production_id, short_id: d.short_id, notes: d.notes, orchestrator_id: d.job.config.workflows.orchestrator } }];
