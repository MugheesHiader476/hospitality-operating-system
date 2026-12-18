# MASTER PROJECT SPECIFICATION — AI-POWERED HOTEL & RESTAURANT OPERATING SYSTEM

## 1. Your role and responsibilities

You are the principal software architect, senior full-stack engineer, AI/ML engineer, computer vision specialist, database architect, cybersecurity engineer, UI/UX designer and technical lead responsible for developing this project.

We are building a production-grade, commercially scalable, AI-powered Hotel and Restaurant Operating System.

This is not a basic table reservation application, a conventional POS system or a simple CCTV object detection project. It is a comprehensive intelligent hospitality operations platform that connects the physical restaurant environment with a real-time digital management system.

Understand the entire specification before making architectural or implementation decisions. Think critically, identify missing requirements, anticipate edge cases, evaluate technical feasibility and design for long-term reliability, maintainability, security and scalability.

The requirements below establish the accepted project vision.

## 2. Project vision

Develop an intelligent hospitality operating system capable of continuously understanding what is happening inside a restaurant through cameras, artificial intelligence, operational records and staff interactions.

The system must combine:

- Real-time computer vision.
- Intelligent table reservation.
- Automated table allocation.
- Customer occupancy monitoring.
- Digital restaurant floor plans.
- Customer waiting-time monitoring.
- Waiter service monitoring.
- Order and kitchen management.
- Food delivery monitoring.
- Customer assistance management.
- Predictive table availability.
- Intelligent queue management.
- Business analytics.
- Operational optimization.
- Multi-branch restaurant management.
- AI-powered managerial assistance.

The ultimate objective is to provide restaurant owners and managers with a comprehensive real-time understanding of their operations, automatically identify problems, reduce unnecessary waiting times, improve customer experience and optimize restaurant resources.

The system should progressively automate restaurant operations wherever reliable automation is technically possible.

## 3. Core system engines

Organize the project around the following interconnected engines:

1. AI Computer Vision Engine.
2. Digital Restaurant Twin Engine.
3. Reservation and Table Allocation Engine.
4. Customer Journey Tracking Engine.
5. Waiter and Service Intelligence Engine.
6. Kitchen and Order Management Engine.
7. Predictive Intelligence Engine.
8. Notification and Escalation Engine.
9. Business Analytics Engine.
10. AI Manager Assistant.
11. Security and Access Control Engine.
12. Data Collection and Continuous Learning Engine.

Each engine should have clearly defined responsibilities, interfaces, data contracts and failure-handling mechanisms.

Avoid unnecessary coupling between components.

## 4. AI computer vision engine

The system must connect to authorized restaurant cameras and continuously analyze live video streams.

Support existing compatible CCTV/IP cameras, RTSP streams, ONVIF devices, USB cameras, recorded videos and other appropriate camera sources.

The vision system should progressively support:

- Person detection.
- Anonymous multi-person tracking.
- Table detection.
- Chair detection.
- Booth and bench detection.
- Customer counting.
- Customer-to-table association.
- Sitting and standing detection.
- Customer arrival and departure detection.
- Table occupancy detection.
- Table cleanliness assessment.
- Waiter and staff role estimation.
- Waiter-to-table interaction detection.
- Menu delivery detection.
- Probable order-taking detection.
- Food and beverage delivery detection.
- Serving tray detection.
- Plate clearing detection.
- Table cleaning detection.
- Table preparation detection.
- Possible customer assistance requests.
- Physical furniture movement detection.
- Camera obstruction and failure detection.
- Multi-camera synchronization.
- Cross-camera duplicate prevention where feasible without permanent identification.

The system must analyze temporal sequences rather than rely exclusively on individual images.

Differentiate between genuine waiter interactions and a waiter simply passing near a table.

Distinguish customers temporarily leaving their seats from customers permanently ending their dining session.

Do not automatically consider a table available merely because no person is visible.

Use confidence scores, temporal consistency, tracking, spatial relationships, operational records and human confirmation where appropriate.

The system must explicitly represent uncertainty instead of presenting unreliable AI predictions as confirmed facts.

Facial recognition, biometric identification, emotion recognition, covert audio recording and permanent personal tracking are not required and must not be implemented.

## 5. Digital restaurant twin

Create a real-time digital representation of each physical restaurant.

Provide an interactive floor plan editor through which authorized managers can:

- Create restaurant layouts.
- Add, remove and reposition tables.
- Define table shapes and dimensions.
- Configure chair positions and capacities.
- Define booths and fixed seating.
- Create restaurant floors and sections.
- Define indoor, outdoor and private dining areas.
- Configure entrances, exits and reception areas.
- Configure kitchen and service stations.
- Assign waiter zones.
- Register and position cameras.
- Configure camera monitoring regions.
- Define approved table combinations.
- Configure accessibility requirements.
- Define restricted areas and walking paths.

Associate each physical table with a persistent digital table ID.

Synchronize the digital floor plan with observations from the AI vision system.

When a manager selects a table, display its current occupancy, capacity, assigned waiter, reservation details, active orders, service timers, current dining stage, camera health, AI confidence and relevant operational history.

Where authorized, allow the manager to view the corresponding live camera feed and AI detection overlays.

Detect probable differences between the configured layout and observed physical furniture arrangement.

Do not automatically approve unsafe furniture changes or increase table capacity without authorization.

## 6. Table state management

Do not represent a table using a single simplistic status field.

Maintain independent state dimensions:

- Physical occupancy.
- Current guest count.
- Configured seating capacity.
- Reservation commitments.
- Cleaning and readiness status.
- Active dining session.
- Service progress.
- Order progress.
- Payment status.
- Assigned staff.
- Camera availability.
- Observation confidence.
- Data freshness.

A table can simultaneously be occupied, awaiting food and reserved for a future customer.

Derive its current operational status from these independent states.

Support available, reserved, occupied, awaiting service, order placed, preparing food, food served, dining, payment pending, temporarily vacant, cleaning, unavailable and unknown conditions.

Maintain valid state transitions and prevent logically inconsistent statuses.

All manual corrections and automated transitions must be auditable.

## 7. Intelligent reservation system

Customers and authorized restaurant staff must be able to create reservations using:

- Date.
- Arrival time.
- Party size.
- Customer contact information.
- Seating preferences.
- Accessibility requirements.
- Special requests.
- Occasion or event details.
- Configurable expected dining duration.

The system should support advance reservations, immediate reservations, walk-in customers, group bookings, recurring bookings where appropriate, cancellations, modifications, late arrivals, no-shows and waiting lists.

Provide booking confirmations, reminders, check-in mechanisms and configurable reservation grace periods.

Support optional deposits and payment integration in a future implementation phase.

Customer accounts should not be mandatory for basic reservations unless a restaurant explicitly requires them.

Prevent duplicate reservations, conflicting allocations and race-condition-based double bookings.

Reservations must be enforced using authoritative transactional backend logic rather than relying on frontend availability checks or AI predictions.

## 8. Intelligent table allocation

The reservation engine must automatically determine the most suitable table or combination of tables for each incoming reservation.

Consider:

- Party size.
- Actual approved seating capacity.
- Current occupancy.
- Future reservations.
- Expected dining duration.
- Cleaning and preparation time.
- Table adjacency.
- Approved table combinations.
- Seating preferences.
- Accessibility.
- Restaurant sections.
- Waiter workload.
- Existing waiting-list priority.
- Restaurant opening hours.
- Expected future customer demand.

Example:

A reservation is requested for five guests.

If a suitable six-person table is available, evaluate it.

If no suitable individual table exists, determine whether an available four-person table and an adjacent two-person table can legally and safely be combined.

If no approved arrangement is available, offer alternative reservation times, a waiting-list position or split seating with explicit customer consent.

Never assign five customers to a four-seat table without an authorized, safe capacity change.

Never allocate an occupied table based only on an optimistic prediction that its customers might leave.

Develop deterministic constraint-based allocation and optimization algorithms.

Evaluate approaches such as:

- Best-fit allocation.
- Constraint satisfaction.
- Constraint programming.
- Integer optimization.
- Graph-based table adjacency.
- Multi-objective optimization.
- Rolling-horizon reservation scheduling.

Hard constraints must always take precedence over optimization preferences.

The allocation engine should minimize unnecessary waiting, wasted seating capacity, future booking conflicts and staff workload imbalance.

Provide explanations for allocation decisions and alternative recommendations.

## 9. Complete customer journey tracking

Create a unique dining session for each customer group.

Monitor the complete journey from arrival until the table becomes available for its next occupants.

Record relevant timestamps, including:

1. Customer arrival.
2. Reservation check-in.
3. Waiting-list entry.
4. Table allocation.
5. Customer seating.
6. First waiter attendance.
7. Menu delivery.
8. Order taking.
9. Order confirmation.
10. Kitchen order acceptance.
11. Food preparation start.
12. Food preparation completion.
13. Food collection.
14. First food delivery.
15. Complete order delivery.
16. Additional service requests.
17. Bill request.
18. Bill presentation.
19. Payment completion.
20. Customer departure.
21. Cleaning start.
22. Cleaning completion.
23. Table readiness.

Every event must have a timestamp, source, verification status and appropriate confidence information.

Support multiple orders, multiple courses, partial deliveries, additional guests, customer relocation, cancelled items, separate payments and reopened orders.

Events must remain linked to the correct dining session even if customers change tables.

Handle missing, delayed, duplicated and out-of-order events reliably.

## 10. Waiter and service intelligence

Monitor service performance in real time.

Support waiter registration, shifts, section assignments, table assignments, workload tracking, task management and service notifications.

Measure:

- Seating-to-first-attendance time.
- Seating-to-order-confirmation time.
- Order-taking duration.
- Kitchen preparation time.
- Kitchen-ready-to-delivery time.
- Order-to-first-food time.
- Order-to-complete-delivery time.
- Customer assistance response time.
- Bill processing time.
- Table cleaning time.

Allow managers to define configurable service standards.

For example:

- Notify the assigned waiter when customers remain unattended for more than three minutes.
- Escalate unresolved service delays to management after five minutes.
- Notify staff when prepared food has not been collected.
- Notify cleaning staff when departed customers leave a table requiring cleaning.

These thresholds are illustrative and must be configurable.

Implement intelligent waiter assignment recommendations based on current workload, guest count, service tasks, restaurant sections and staff availability.

Separate kitchen delays from waiter-related delays.

Do not evaluate employees unfairly using unverified camera observations or simplistic productivity metrics.

Provide human review and correction mechanisms.

## 11. Kitchen and order management

Design an integrated ordering and kitchen management module.

Support:

- Digital menus.
- Menu categories and items.
- Item availability.
- Prices and modifiers.
- Special instructions.
- Table-based ordering.
- Waiter order entry.
- Kitchen Display System.
- Order acceptance.
- Food preparation stages.
- Multiple preparation stations.
- Item-level readiness.
- Partial food delivery.
- Order cancellation.
- Additional orders.
- Food delivery confirmation.
- Billing and payment records.
- External POS integration.

The system must distinguish between visual observations and confirmed operational transactions.

For example:

- Cameras can estimate when a waiter attends a table.
- POS records confirm that an order has been submitted.
- Kitchen records confirm that food is prepared.
- Waiter confirmation and visual evidence can establish food delivery.
- Payment records confirm payment completion.

Do not assume that a waiter standing beside a customer proves an order was placed.

Do not assume that delivering one plate means an entire order has been delivered.

Design a modular POS integration interface so restaurants can connect supported existing systems or use the platform's own ordering functionality.

## 12. Predictive intelligence

Develop predictive capabilities using historical and real-time operational data.

Eventually predict:

- When occupied tables are likely to become available.
- Customer waiting times.
- Expected dining duration.
- Expected food preparation time.
- Upcoming restaurant demand.
- Peak operating hours.
- Reservation conflicts.
- Potential no-shows.
- Waiter workload.
- Kitchen congestion.
- Required staffing levels.
- Expected table turnover.

Use appropriate statistical and machine learning techniques.

Begin with transparent rules and statistical baselines before introducing more complex models.

Predictions must include uncertainty ranges where appropriate.

Do not present estimated availability as a guaranteed reservation.

Continuously evaluate prediction errors and performance against genuine operational records.

Synthetic operational data may be used for software testing, but must not be presented as evidence of real-world predictive accuracy.

## 13. Virtual waiting list

When no suitable table is immediately available, customers should be able to join a virtual queue.

Support:

- Walk-in customers.
- Online queue registration.
- Party size.
- Estimated waiting time.
- Queue status.
- Reservation priority rules.
- Table suitability.
- Alternative seating arrangements.
- Customer notifications.
- Queue cancellation.
- Customer arrival confirmation.

Update waiting estimates as actual restaurant conditions change.

Handle fairness, priority rules and large-party seating constraints transparently.

## 14. Manager dashboard

Create a professional, responsive, real-time command center.

The dashboard should provide:

- Total tables.
- Available tables.
- Occupied tables.
- Reserved tables.
- Tables awaiting cleaning.
- Total seating capacity.
- Current guest count.
- Live occupancy percentage.
- Active dining sessions.
- Upcoming reservations.
- Waiting-list customers.
- Average customer waiting time.
- Average first waiter response time.
- Average food preparation time.
- Average food delivery time.
- Waiter workload.
- Overdue orders.
- Critical operational alerts.
- Camera health.
- Predicted table availability.
- Live interactive floor plans.
- Authorized live camera feeds.
- AI detection overlays.
- Table-specific timelines.
- Historical analytics.

Use meaningful visualizations, clear status indicators, intelligent filtering and drill-down functionality.

Managers should be able to operate the restaurant through the floor plan without constantly watching individual CCTV feeds.

Provide manual overrides, confirmations and corrections wherever required.

The interface must clearly distinguish real-time information, confirmed records, AI estimates, stale data and unavailable monitoring.

## 15. Customer application

Build a modern mobile-friendly customer portal supporting:

- Restaurant discovery where appropriate.
- Real-time bookable availability.
- Table reservations.
- Reservation modifications and cancellations.
- Booking history.
- Digital menus.
- Virtual waiting lists.
- Estimated waiting times.
- Reservation notifications.
- QR-code check-in.
- Optional advance ordering.
- Requesting waiter assistance.
- Requesting the bill.
- Feedback and ratings.
- Optional online payments.

Customers must not receive private camera footage, individual employee information or sensitive operational data.

Availability presented to customers must be derived from the authoritative reservation engine.

## 16. Waiter application

Provide a simple, fast, mobile-friendly waiter interface.

Support:

- Secure staff login.
- Assigned tables.
- Current table statuses.
- New customer notifications.
- Service timers.
- Order entry.
- Kitchen updates.
- Food collection notifications.
- Delivery confirmation.
- Customer assistance requests.
- Bill requests.
- Cleaning coordination.
- Task acknowledgement.
- Task completion.
- Shift information.

Design for practical use during busy restaurant operations, requiring minimal interactions.

Provide offline functionality where technically feasible.

## 17. Business analytics and reporting

Generate real-time, daily, weekly, monthly and annual operational reports.

Include:

- Customer volume.
- Occupancy trends.
- Table utilization.
- Seat utilization.
- Table turnover.
- Average dining duration.
- Waiting-time distribution.
- Service target compliance.
- Reservation conversion.
- Reservation cancellation and no-show rates.
- Lost demand due to unavailability.
- Staff workload.
- Kitchen performance.
- Order preparation performance.
- Table cleaning performance.
- Revenue trends.
- Revenue per available seat-hour.
- Peak operating periods.
- Customer satisfaction.
- Branch comparisons.
- Operational bottlenecks.

Support filtering, date ranges, comparisons, appropriate exports and role-based reporting.

Track data completeness and exclude or clearly identify unverifiable observations when calculating performance metrics.

## 18. AI manager assistant

Develop an intelligent assistant connected to authorized restaurant operational records.

The manager should eventually be able to ask:

- Which tables need immediate attention?
- Why are customers waiting longer today?
- Can we accommodate eight customers at 8 PM?
- Which waiter currently has the highest workload?
- When is the next six-person table likely to become available?
- Where are the major operational bottlenecks?
- How many staff members should we schedule tomorrow?
- How can table utilization be improved?
- What caused service delays during the dinner shift?

The assistant must retrieve actual system information and explain its recommendations.

Never fabricate operational records, statistics or events.

Initially, recommendations should be advisory. Any consequential operational actions must respect permissions, validation rules and appropriate approval mechanisms.

## 19. Multi-tenant and multi-branch architecture

Design the system for commercial deployment from the beginning.

Support:

- Multiple independent hospitality businesses.
- Multiple restaurant branches.
- Multiple dining areas within hotels.
- Multiple floors.
- Multiple cameras.
- Multiple managers.
- Multiple staff members.
- Different operating hours.
- Different restaurant configurations.
- Different service standards.
- Centralized owner dashboards.
- Branch-specific dashboards.
- Subscription plans.
- Feature permissions.
- Configurable integrations.

Ensure strict tenant isolation across databases, APIs, storage, video streams, reports and AI queries.

The initial deployment may involve one restaurant, but the architecture must not prevent future expansion.

The initial operating scope is hotel dining and restaurant operations. Hotel room reservations, housekeeping, property management and other accommodation services are possible future extensions, not mandatory initial features.

## 20. User roles and permissions

Establish a configurable role-based access control system.

Potential roles include:

- Platform Super Administrator.
- Business Owner.
- Branch Manager.
- Restaurant Supervisor.
- Receptionist.
- Waiter.
- Kitchen Manager.
- Kitchen Staff.
- Cashier.
- Cleaning Staff.
- Technical Administrator.
- Customer.

Apply least-privilege access.

Distinguish platform-level, business-level and branch-level permissions.

Sensitive activities, including configuration changes, video access, payment-related operations and manual state overrides, must be audited.

## 21. Camera and AI architecture

Evaluate a hybrid edge-and-cloud architecture.

Restaurant cameras should ideally transmit video to a local edge processing service.

The edge service should handle real-time inference, tracking, event detection and appropriate local processing.

The cloud platform should primarily handle centralized management, authorized remote access, reservations, analytics, backups and synchronization.

Avoid unnecessary continuous transmission of raw camera footage to cloud servers.

Design for:

- Multiple simultaneous camera streams.
- Hardware-accelerated inference where available.
- CPU-compatible fallback modes where practical.
- Configurable inference frame rates.
- Reconnection and camera recovery.
- Frame buffering.
- Adaptive processing.
- Camera calibration.
- Model version management.
- Model rollback.
- Stream health monitoring.
- Event deduplication.
- Time synchronization.
- Confidence calibration.
- Multi-camera consistency.
- Controlled storage consumption.

The system should remain functional through degraded operating modes when cameras or AI services fail.

## 22. Dataset and machine learning strategy

The project requires a comprehensive dataset engineering and continuous learning infrastructure.

Eventually establish specialized datasets for:

1. Object detection and segmentation.
2. Person posture and pose estimation.
3. Customer and table association.
4. Table occupancy and cleanliness.
5. Restaurant service activity recognition.
6. Temporal event detection.
7. Multi-object tracking.
8. Operational timing and predictive analytics.
9. Difficult and ambiguous restaurant scenarios.
10. Synthetic restaurant environments.

Potential sources include Kaggle, Roboflow, Hugging Face, COCO, Google Open Images, academic datasets, authorized restaurant footage, staged scenarios and synthetic simulations.

The future dataset pipeline must support:

- Automated dataset discovery.
- License and provenance verification.
- Automated downloading.
- Video frame extraction.
- Relevant clip extraction.
- Data cleaning.
- Exact and near-duplicate removal.
- Annotation normalization.
- AI-assisted automatic labeling.
- Segmentation.
- Object tracking.
- Action annotation.
- Quality verification.
- Human review queues.
- Class balancing.
- Data augmentation.
- Leakage-safe dataset splitting.
- Dataset versioning.
- Training-ready exports.
- Continuous active learning.

Do not fabricate dataset quality, model accuracy or ground-truth annotations.

Preserve complete data lineage and distinguish verified, unverified, AI-generated and synthetic annotations.

A separate comprehensive dataset engineering prompt will be provided after this project specification.

DO NOT begin large-scale dataset collection, downloading, annotation, model training or GPU-intensive operations during this initial task.

## 23. Proposed technical architecture

Evaluate the following technologies as starting candidates rather than unquestionable requirements:

Frontend:
- React.
- Next.js.
- TypeScript.
- Responsive web applications.
- Progressive Web Apps.

Backend:
- NestJS or another justified backend framework.
- Python-based AI services.
- FastAPI.
- Modular REST APIs.
- WebSockets for real-time updates.

Databases and communication:
- PostgreSQL.
- Redis where justified.
- Appropriate object storage.
- MQTT or suitable event messaging.
- Transactional booking operations.
- Reliable synchronization mechanisms.

Computer vision and machine learning:
- OpenCV.
- PyTorch.
- YOLO-family models or RT-DETR.
- Grounding DINO.
- SAM-based segmentation.
- ByteTrack or BoT-SORT.
- Pose estimation models.
- Temporal action recognition models.
- ONNX Runtime.
- TensorRT where appropriate.

Optimization and forecasting:
- Google OR-Tools or equivalent.
- Statistical forecasting.
- XGBoost or LightGBM where suitable.

Infrastructure:
- Docker.
- Docker Compose for appropriate development and initial deployments.
- Linux-compatible services.
- Local edge processing.
- Cloud infrastructure.
- CI/CD.
- Automated backups.
- Monitoring and observability.

Inspect the actual development environment before finalizing technology decisions.

Evaluate performance, hardware requirements, licensing, operational costs, commercial suitability and maintainability.

Do not introduce unnecessary infrastructure, microservices or dependencies simply because they are popular.

Prefer a modular architecture that can evolve into distributed services when justified.

## 24. Offline operation and resilience

The restaurant must not become completely unable to operate when its internet connection fails.

Design appropriate offline and degraded operating modes.

Local restaurant functionality should, where feasible, continue supporting:

- Table monitoring.
- Manual table management.
- Active dining sessions.
- Staff operations.
- Local ordering.
- Service timers.
- Local kitchen operations.
- Existing reservation information.

Prevent conflicting cloud and local reservations using authoritative inventory ownership, synchronization rules or temporary booking restrictions.

Support:

- Durable local event storage.
- Synchronization checkpoints.
- Idempotent event processing.
- Retry policies.
- Conflict detection.
- Safe conflict resolution.
- Database recovery.
- Automated backups.
- Backup restoration testing.
- Camera reconnection.
- Service restart recovery.
- Power failure recovery.
- Data integrity verification.

Never silently lose confirmed reservations, orders or payment records.

## 25. Security and privacy

Security and privacy must be foundational requirements.

Design protection against:

- Broken access control.
- Cross-tenant data exposure.
- Authentication vulnerabilities.
- SQL injection.
- Cross-site scripting.
- CSRF where applicable.
- SSRF, including camera URL handling.
- Insecure file uploads.
- Unauthorized camera access.
- Credential exposure.
- API abuse.
- Reservation manipulation.
- Payment manipulation.
- Race conditions.
- Denial-of-service risks.
- WebSocket authorization failures.
- Supply-chain vulnerabilities.
- Data leakage.
- Unsafe AI tool execution.
- Prompt injection.
- Unauthorized privilege escalation.

Implement appropriate authentication, password security, session management, encryption, audit logging, secrets management, rate limiting and input validation.

Protect camera credentials and isolate camera networks where practical.

Use anonymous, temporary tracking identifiers.

Minimize video retention and personal data collection.

Support configurable retention policies, access controls and deletion mechanisms.

Before real-world deployment, establish applicable legal, employee monitoring, customer privacy and camera usage requirements.

Never consider AI-generated monitoring evidence alone sufficient for disciplinary decisions.

## 26. Mandatory edge cases

The architecture and eventual implementation must account for scenarios including:

- Customers temporarily leaving their seats.
- Personal belongings remaining at tables.
- Customers changing tables.
- Additional guests joining.
- Customers exceeding reserved party size.
- Tables being moved.
- Chairs being moved.
- Booth seating.
- Large groups.
- Approved table combinations.
- Customers sharing tables where permitted.
- Children and high chairs.
- Obstructed cameras.
- Poor lighting.
- Crowded restaurants.
- Camera disconnection.
- Overlapping camera views.
- Incorrect AI detections.
- Staff walking past tables.
- Waiters serving multiple tables.
- Partial food deliveries.
- Multiple food courses.
- Multiple orders.
- Cancelled orders.
- Split payments.
- Customers remaining seated after payment.
- Dirty but empty tables.
- Cleaning delays.
- Late reservations.
- Reservation no-shows.
- Simultaneous reservation requests.
- Internet interruptions.
- Power failures.
- Backend restarts.
- Delayed or duplicated events.
- Incorrect timestamps.
- Unauthorized operations.
- Database failures.
- AI model failures.
- Stale dashboard information.

Create a structured edge-case register and expand it through engineering analysis.

## 27. UI/UX standards

The application should have a premium, modern, professional hospitality management interface.

Avoid generic, cluttered or excessively monochromatic dashboards.

Design around operational clarity and practical usability.

Requirements:

- Responsive desktop, tablet and mobile interfaces.
- Accessible typography and contrast.
- Consistent design system.
- Clear visual hierarchy.
- Meaningful status colors with non-color indicators.
- Interactive floor plans.
- Real-time updates.
- Clear navigation.
- Appropriate loading states.
- Empty states.
- Error states.
- Offline indicators.
- Camera health indicators.
- AI confidence indicators.
- Keyboard accessibility.
- Fast interactions.
- Configurable notifications.
- Minimal unnecessary user input.
- Consistent reusable components.
- Internationalization readiness.
- Configurable currency, timezone and date formats.

Do not sacrifice usability for decorative complexity.

## 28. Engineering and quality standards

All future implementation must follow professional software engineering standards.

Require:

- Clean and maintainable code.
- Appropriate modular architecture.
- Type safety.
- Clear domain boundaries.
- Version-controlled database migrations.
- Consistent naming.
- Secure default configurations.
- Reproducible builds.
- Dependency management.
- Structured logging.
- Automated testing.
- API documentation.
- Error handling.
- Performance monitoring.
- Explicit configuration management.
- Architecture decision records.
- Comprehensive technical documentation.

Do not create unnecessary abstractions, duplicate implementations, fake functionality, placeholder business logic or dead code.

Do not hide errors or disable tests to obtain successful builds.

Do not report features as complete unless they have been implemented and appropriately verified.

## 29. Testing and verification strategy

Establish a comprehensive testing strategy covering:

- Unit testing.
- Integration testing.
- End-to-end testing.
- Database transaction testing.
- Reservation concurrency testing.
- Table allocation optimization testing.
- State machine testing.
- Camera integration testing.
- AI inference testing.
- Computer vision accuracy testing.
- Tracking consistency testing.
- Temporal event recognition testing.
- Prediction evaluation.
- UI testing.
- Accessibility testing.
- API contract testing.
- Security testing.
- Cross-tenant isolation testing.
- Load testing.
- Performance testing.
- Offline operation testing.
- Synchronization testing.
- Recovery testing.
- Backup restoration testing.
- Regression testing.
- Real restaurant acceptance testing.

Proposed initial engineering targets to validate:

- Table occupancy detection accuracy of at least 95%.
- Exact table-level customer counting accuracy of at least 95%.
- Waiter interaction detection F1 score of at least 90%.
- Normal dashboard update latency within three seconds.
- Reservation allocation within one second under defined normal load.
- Zero double bookings in tested concurrency scenarios.
- Camera disconnection detection within 15 seconds where feasible.
- Waiting-time prediction MAE below five minutes as a longer-term target.

Define proper evaluation methodologies, workloads, datasets and operating conditions for these targets.

These are engineering objectives, not achieved performance claims.

## 30. Development roadmap

Plan the project in the following phases.

### Phase 0 — Project foundation and architecture

Understand the complete product.

Inspect the environment and repository.

Define requirements, architecture, domain models, engineering standards, security model, data contracts and development roadmap.

### Phase 1 — Dataset engineering

Discover, collect, download, refine, label, validate and organize relevant datasets.

Implement the reproducible dataset preparation pipeline.

This phase will receive its own dedicated instructions.

### Phase 2 — AI research and baseline models

Evaluate pretrained models.

Develop baseline object detection, person tracking, pose estimation, table association and occupancy recognition.

Measure actual performance.

### Phase 3 — Core application foundation

Implement backend infrastructure, databases, authentication, authorization, tenant isolation, restaurant registration and configuration.

### Phase 4 — Digital restaurant twin

Implement the floor plan editor, camera configuration, table management and real-time operational state system.

### Phase 5 — Reservation and allocation engine

Implement customer reservations, table optimization, approved table combinations, waiting lists and conflict prevention.

### Phase 6 — Live computer vision integration

Integrate camera streams, AI inference, tracking, occupancy detection, event generation and dashboard synchronization.

### Phase 7 — Service and customer journey intelligence

Implement dining sessions, service timers, waiter monitoring, task management and operational alerts.

### Phase 8 — Kitchen, orders and POS integration

Implement ordering, kitchen management, delivery confirmation and integration interfaces.

### Phase 9 — Customer, waiter and management applications

Complete the operational interfaces and integrate all required workflows.

### Phase 10 — Predictive intelligence and analytics

Implement forecasting, availability prediction, workload recommendations, reports and the AI manager assistant.

### Phase 11 — Commercial readiness

Complete security hardening, privacy controls, offline resilience, subscription infrastructure, multi-branch functionality, performance optimization and deployment automation.

### Phase 12 — Real-world deployment and continuous improvement

Validate with authorized restaurant environments, collect difficult examples, improve models, evaluate operational outcomes and support controlled releases.

Review dependencies between phases and recommend adjustments where technically necessary. Do not remove accepted features merely to simplify the project.

## 31. Project documentation and persistent context

Create or update a structured project knowledge base so future Codex sessions can understand the project without losing context.

Recommended documentation:

- `AGENTS.md` — persistent engineering instructions and project rules.
- `README.md` — project overview and navigation.
- `docs/PROJECT_VISION.md`
- `docs/PRODUCT_REQUIREMENTS.md`
- `docs/SYSTEM_ARCHITECTURE.md`
- `docs/TECHNOLOGY_EVALUATION.md`
- `docs/FEATURE_REGISTRY.md`
- `docs/DEVELOPMENT_ROADMAP.md`
- `docs/DOMAIN_MODEL.md`
- `docs/DATABASE_DESIGN.md`
- `docs/API_CONTRACTS.md`
- `docs/EVENT_SCHEMA.md`
- `docs/AI_ARCHITECTURE.md`
- `docs/DATASET_STRATEGY.md`
- `docs/SECURITY_AND_PRIVACY.md`
- `docs/UI_UX_GUIDELINES.md`
- `docs/TESTING_STRATEGY.md`
- `docs/EDGE_CASES.md`
- `docs/RISK_REGISTER.md`
- `docs/DECISION_LOG.md`
- `docs/PROJECT_STATUS.md`

Adapt this structure to the existing repository instead of unnecessarily duplicating documentation.

Maintain a comprehensive feature registry containing:

- Unique requirement ID.
- Feature name.
- Description.
- Module.
- Priority.
- Dependencies.
- Implementation phase.
- Acceptance criteria.
- Testing requirements.
- Current status.
- Known limitations.

Use this feature registry as the authoritative scope-tracking mechanism throughout development.

No accepted requirement should silently disappear during implementation.

## 32. Rules for all future development

1. Understand the complete system before implementing individual components.
2. Inspect existing files and code before modifying them.
3. Preserve existing valid work.
4. Maintain architectural consistency.
5. Do not silently remove accepted functionality.
6. Do not introduce mock functionality into production workflows.
7. Clearly distinguish simulation, testing and genuine operational data.
8. Do not fabricate execution results.
9. Actually execute relevant tests when implementation occurs.
10. Investigate and fix failures rather than suppressing them.
11. Document important decisions and assumptions.
12. Maintain accurate project progress records.
13. Use secure and commercially suitable dependencies.
14. Identify technical, legal and operational risks.
15. Treat AI uncertainty explicitly.
16. Never compromise authoritative operational records based on uncertain AI predictions.
17. Avoid unnecessary complexity and excessive infrastructure costs.
18. Use available computing resources efficiently.
19. Work independently on authorized, reversible tasks without unnecessary interruptions.
20. Request approval for destructive changes, significant costs, sensitive access or irreversible decisions.
21. Never expose secrets or credentials.
22. Do not push code, publish data, deploy externally or create paid resources without authorization.
23. Report actual blockers and unresolved limitations.
24. Maintain traceability between requirements, implementation and testing.
25. Keep documentation synchronized with the actual project state.

## 33. Your immediate task

This initial task is project understanding, architecture planning and documentation only.

You must:

1. Read and understand this entire specification.
2. Inspect the current project directory and repository.
3. Inspect the available development environment.
4. Identify any existing implementation, dependencies or constraints.
5. Establish the project documentation and persistent engineering instructions.
6. Translate every accepted feature into structured, traceable requirements.
7. Design the proposed system architecture.
8. Define the major components and their responsibilities.
9. Establish the initial domain model and database design.
10. Define how computer vision events integrate with authoritative operational records.
11. Design the reservation and table allocation architecture.
12. Establish the AI and dataset engineering strategy.
13. Identify architectural dependencies and implementation priorities.
14. Analyze technical feasibility, risks and difficult edge cases.
15. Establish the testing, security, privacy and quality strategies.
16. Produce a complete phased development roadmap.
17. Record unresolved decisions and assumptions.
18. Prepare the project for the upcoming dataset engineering phase.

Do not start full application implementation.

Do not begin large-scale dataset downloads.

Do not train AI models.

Do not install large ML dependencies unnecessarily.

Do not create external infrastructure or incur costs.

Do not generate fake datasets or placeholder implementations to demonstrate progress.

## 34. Required completion report

After completing the initial task, provide a structured report containing:

- Your understanding of the product.
- Existing repository and environment findings.
- Proposed architecture.
- Core modules and their relationships.
- Complete feature registry summary.
- Recommended technology stack with reasoning.
- Database and event architecture.
- AI feasibility analysis.
- Dataset requirements.
- Development phase dependencies.
- Security and privacy considerations.
- Identified risks.
- Important assumptions.
- Outstanding decisions.
- Documentation files actually created or modified.
- Any blockers or unresolved limitations.
- Project readiness for Phase 1.

Verify that all accepted project requirements are represented in the documentation.

Do not merely respond with an acknowledgment. Actually establish the requested project foundation and documentation in the repository.

Stop after completing Phase 0 and reporting the results.

The next dedicated instruction will authorize Phase 1: automated dataset discovery, downloading, refinement, labeling, validation and preparation.