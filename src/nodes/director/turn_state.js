// Holds the director state between tool-calling turns.
const st = $input.first().json;
return [{ json: { ...st, turn: (st.turn || 0) + 1 } }];
