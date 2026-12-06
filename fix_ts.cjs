const fs = require('fs');
const path = '/c/Users/youss/wfm_check/src/components/FlameCharacter.tsx';
let content = fs.readFileSync(path, 'utf8');

// Fix the import
content = content.replace(
  "import { motion } from 'motion/react';",
  "import { motion, type Variants } from 'motion/react';"
);

// Fix flameVariants with proper type assertion
const newVariants = `const flameVariants: Variants = {
    idle: {
      y: [0, -3, 0],
      rotate: [-1.5, 1.5, -1.5],
      scale: [1, 1.03, 1],
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 2.8, ease: 'easeInOut' as any },
    },
    hover: {
      scale: 1.08,
      rotate: 4,
      y: -4,
      transition: { duration: 0.2, ease: 'easeOut' as any },
    },
    thinking: {
      rotate: [-3, 3, -3],
      y: [-2, 2, -2],
      scale: 1.04,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.4, ease: 'easeInOut' as any },
    },
    guiding: {
      rotate: -12,
      x: [0, 3, 0],
      scale: 1.06,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.6, ease: 'easeInOut' as any },
    },
    success: {
      y: [0, -10, 0, -5, 0],
      scale: [1, 1.15, 1.05, 1.1, 1],
      rotate: [0, -8, 8, -4, 0],
      transition: { duration: 0.8, ease: 'easeOut' as any },
    },
  }`;

content = content.replace(
  /const flameVariants = \{[\s\S]*?\};/,
  newVariants
);

fs.writeFileSync(path, content);
console.log('Fixed');
