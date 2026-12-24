const MONTH_NAMES = {
  1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'May', 6: 'Jun',
  7: 'Jul', 8: 'Aug', 9: 'Sep', 10: 'Oct', 11: 'Nov', 12: 'Dec'
};

function formatListLabel(listId, year, month) {
  const m = MONTH_NAMES[Number(month)] || String(month).padStart(2, '0');
  return `List #${listId} (${m} ${year})`;
}

module.exports = { formatListLabel };
