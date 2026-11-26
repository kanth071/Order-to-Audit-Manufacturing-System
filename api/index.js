const { app, ensureSeeded } = require('../server/index');

ensureSeeded();

module.exports = app;
