# Phase 4.5.1 — Windows fixture repair

Workflow 49648900894 failed with C# CS0136 in tests/RustGolden.cs: advanced fixture declared `parts` in a child scope of the existing session fixture's `parts` variable. Rename only the advanced fixture local variable and its reference to `advancedParts`. No effect implementation, reference signal, parameter, tolerance, original application or protected ref changed. All three workflows must pass on the repair before certification.
