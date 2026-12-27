import { z } from 'zod';

// By default zod compiles each schema into a function, and first tests whether it may. The site's
// policy allows no compiled code, so that test alone would be blocked and logged on every visit.
z.config({ jitless: true });
