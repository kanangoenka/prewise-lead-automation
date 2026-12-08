# Qualification prompt pack

- [v1](v1.txt) specifies literal field extraction from explicit evidence.
- [v2](v2.txt) adds guidance for conflicting claims, typos and mixed-language requests. It is the default.
- [Qualification schema](../qualification.mjs) defines all required output fields and the local validation. Contact comes from the capture payload and is excluded from extraction.
- [Approved templates](../workflow.mjs) define the complete outbound text. Lead text cannot become an outbound template. The repair instruction requests a complete conforming object after any failed provider attempt.

The application sends the lead message as a JSON user message and requests a strict schema. The extractor has no CRM, calendar or delivery tools. Routing checks known instruction manipulation patterns, explicit opt-out, and sensitive cases in code before model use.
