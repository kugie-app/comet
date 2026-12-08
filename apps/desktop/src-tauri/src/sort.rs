//! Sorting threads into conversations and stacks. Filled in by the stacks engine.

use std::collections::BTreeSet;

use crate::state::AppState;

pub fn classify(_state: &AppState, _threads: &BTreeSet<(String, String)>) {}
