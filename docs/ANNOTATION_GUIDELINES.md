# Annotation guidelines (ontology 1.0.0)

These guidelines govern every label in a SecureStore dataset release. The machine-readable ontology is `DATASET_ONTOLOGY.json`.

## Core rules
1. **Label what is visible, not what is operationally true.**
   - A table is `empty` only if no person is visibly associated with it.
   - "Empty" says nothing about readiness, billing or reservations.
   - A person standing beside a table is a person with posture `standing`. They are not a waiter.
2. **Unknown is never negative.**
   - Leave a class `unknown` for a sample if it was not exhaustively annotated there.
   - COCO samples are `unknown` for plate, tray, booth, counter, food_container and cleaning_equipment. COCO has no such classes.
   - Exports for each origin list only the classes with exhaustive coverage in that origin.
3. **Role needs context.**
   - `customer`, `staff`, `waiter` and `kitchen_staff` may only be assigned from verified operational context, such as a POS service record aligned in time, or from documented reviewer evidence.
   - Clothing, appearance, age, gender or any demographic cue is never sufficient.
   - The default is `unknown`.
4. **Forbidden attributes.**
   - Never record identity, name, face boxes for recognition, biometric descriptors, emotion, age, gender, ethnicity or any demographic attribute.
   - Track ids are anonymous and scoped to a clip.
5. **Provenance on every label.** Each label is one of: `source_provided`, `ai_candidate`, `heuristic_candidate`, `human_reviewed`, `synthetic`, `verified` or `unknown`. Only `human_reviewed` (after the double-review rule in the review guide) and `synthetic` exact geometry count as verified.

## Geometry
- **Boxes.** `[x_min, y_min, width, height]` in absolute pixels on the stored image.
  - The origin is top-left.
  - Draw a tight box around visible pixels.
  - Synthetic data also carries `bbox_amodal`, the full extent including occluded parts.
- **Truncation.** Boxes at the image border must not extend beyond it. Overhang of up to 1 px from source float error is flagged, not changed.
- **Keypoints.** COCO-17 order. `v=0` means not labelled, `v=1` labelled but not visible, `v=2` visible.
- **Crowds.** `iscrowd=1` regions are ignore regions. Candidates inside them are neither true nor false positives.

## Classes (physical)
person · dining_table · chair · booth · bench · sofa · counter · plate · bowl · cup · glass · bottle · cutlery · tray · food_item · food_container · cleaning_equipment · kitchen_equipment.

Edge cases:
- **Combined tables.** Label each physical table separately. The combination itself is an operational fact (`rest_combinations`).
- **Booth vs sofa.** A booth is fixed seating attached to a table or wall. A free-standing upholstered seat is a sofa.
- **People that aren't there.** Do not label posters, photos, reflections, mirrors, screens or mannequins as `person`. Record them as hard negatives.
- **Children.** Children seated with adults are `person`. Record no age attribute.
- **Partial people.** Partially visible people are labelled. Set occlusion to `partial` or `heavy`.

## Posture
`seated | standing | walking | bending | reaching | other | unknown`.
- **Seated:** weight on a seat. **Standing:** upright, feet on the floor, not moving. **Walking:** visible stride, or motion between frames.
- In single images, prefer `unknown` to guessing.
- The automatic posture rule (`posture-rule-1`) only produces `seated`, `standing` or `unknown`, as a `heuristic_candidate`.

## Table observation
`occupied | empty | partially_observed | obstructed | unknown`.
- **occupied:** at least one seated person is visibly associated with the table.
- **obstructed:** the table is visible, but its seats are hidden by occluders.
- **partially_observed:** the table is cut off by the frame or mostly hidden.
- **unknown:** for example, only standing people are near the table.
- Guest count is the number of visible associated seated persons.

## Service actions (temporal)
`arrival, seating, menu_interaction, staff_approach, staff_table_interaction, food_delivery, beverage_delivery, food_collection, customer_departure, dish_collection, cleaning, other, unknown`.
- Each action has a start and end in seconds, each with its own uncertainty, plus anonymous track ids and the evidence frames.
- An action involving staff requires a staff role established under rule 3.
- `food_delivery` is a visual event. It is evidence for `restaurant.item_served`, never a substitute for it.

## Spatial relations
`person_at_table`, `person_on_chair` (and `person_on_booth` in synthetic data), `object_on_table`, `person_in_region`, `staff_interacting_with_table`, `person_entering_region`, `person_leaving_region`. Relations reference object ids within the same sample.

## Hard negatives and difficult scenes
Tag these rather than discard them: low light, backlight, motion blur, crowding, heavy occlusion, camera obstruction, reflections, mirrors, posters, unusual furniture, outdoor dining, empty tables with tableware, staff cleaning near guests. A hard negative must be **confirmed** (human-reviewed) before it may be used as a negative.
