/* AUD-07: paste in Zen Browser Console, then wake or restore grouped tabs.
 * A separate observer samples existing sections for 30 seconds, then disconnects.
 * Counts are a proxy for mutation batch size, not module callback counts or CPU.
 * Sections added during the sample are not observed. No tab titles or URLs are read.
 */
(() => {
  const sections = [...document.querySelectorAll('.zen-workspace-normal-tabs-section')];
  if (!sections.length) return 'AUD-07 proxy: no grouped-tab sections found';
  let deliveries = 0, attributeRecords = 0, maxAttributesPerDelivery = 0;
  const observer = new MutationObserver(records => {
    deliveries++;
    const count = records.filter(r => r.type === 'attributes').length;
    attributeRecords += count;
    maxAttributesPerDelivery = Math.max(maxAttributesPerDelivery, count);
  });
  for (const section of sections) observer.observe(section, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['pending', 'discarded', 'zen-dormant'] });
  setTimeout(() => {
    observer.disconnect();
    console.log('AUD-07 proxy: sections=' + sections.length + ' deliveries=' + deliveries +
      ' attributeRecords=' + attributeRecords + ' maxAttributesPerDelivery=' + maxAttributesPerDelivery +
      ' (proxy only; not module calls or CPU; new sections excluded)');
  }, 30000);
  return 'AUD-07 proxy: measuring for 30 seconds; wake or restore grouped tabs, then copy the result';
})()
