// -- Constants ----------------------------------------------------------------

// The span of a main track written as text, on its `<p>` in the Composer namespace, when it differs from the `<p>`.
const MAIN_BEGIN_ATTRIBUTE = "mainBegin";
const MAIN_END_ATTRIBUTE = "mainEnd";

// Marks a main track with no timing on a `<p>` timed by its background, so a reread does not time it with the `<p>`.
const MAIN_UNTIMED_ATTRIBUTE = "mainUntimed";

// -- Exports ------------------------------------------------------------------

export { MAIN_BEGIN_ATTRIBUTE, MAIN_END_ATTRIBUTE, MAIN_UNTIMED_ATTRIBUTE };
