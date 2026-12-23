const { simpleCrudRouter } = require('../utils/crudFactory');

module.exports = simpleCrudRouter('person', {
  fields: ['name', 'icon', 'color', 'sortOrder', 'isSelf'],
  requiredFields: ['name'],
});
