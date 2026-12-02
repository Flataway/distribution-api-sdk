import type { NextConfig } from 'next';

const config: NextConfig = {
    // Next writes an AGENTS.md into the project on `next dev` unless told not to.
    agentRules: false,
};

export default config;
