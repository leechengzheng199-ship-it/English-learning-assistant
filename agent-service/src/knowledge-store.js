'use strict';

/**
 * Knowledge store — ima only, no local provider.
 */
const { createImaKnowledgeProvider } = require('./ima-knowledge-provider');

function createKnowledgeStore(config = {}, deps = {}) {
  const ima = createImaKnowledgeProvider(config, deps);

  return {
    async search(query, allowedSources) {
      return ima.search(query, allowedSources);
    },
    status() {
      return ima.status();
    },
    provider: ima,
  };
}

module.exports = { createKnowledgeStore };
