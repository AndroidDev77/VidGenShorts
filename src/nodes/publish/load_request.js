const req = $('Prepare Upload').first().json;
return [{ json: { _store: { op: 'load', production_id: req.production_id } } }];
