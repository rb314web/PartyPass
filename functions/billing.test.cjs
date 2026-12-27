const { test } = require('node:test');
const assert = require('node:assert/strict');
const { digest, readNotification } = require('./lib/billing');
test('Autopay standard POST and ITN signatures', () => {
  assert.equal(
    digest(['2', '100', '1.50'], '2test2'),
    '2ab52e6918c6ad3b69a8228a2ab815f11ad58533eeed963dd990df8d8c3709d1'
  );
  const xml =
    '<transactionList><serviceID>1</serviceID><transactions><transaction><orderID>11</orderID><remoteID>91</remoteID><amount>11.11</amount><currency>PLN</currency><gatewayID>1</gatewayID><paymentDate>20010101111111</paymentDate><paymentStatus>SUCCESS</paymentStatus><paymentStatusDetails>AUTHORIZED</paymentStatusDetails></transaction></transactions><hash>a103bfe581a938e9ad78238cfc674ffafdd6ec70cb6825e7ed5c41787671efe4</hash></transactionList>';
  assert.equal(readNotification(xml, '1', '1test1').orderID, '11');
  assert.throws(() =>
    readNotification(xml.replace('11.11', '21.11'), '1', '1test1')
  );
  assert.throws(() => readNotification(xml, '2', '1test1'));
});

test('paid plan ends at the exact boundary even before the scheduler runs', () => {
  const { effectivePlan } = require((process.env.PP_FUNCTIONS_BUILD || './lib') + '/effectivePlan');
  const profile = {planType:'pro',paidUntil:{toMillis:()=>1000}};
  assert.equal(effectivePlan(profile,999),'pro');
  assert.equal(effectivePlan(profile,1000),'starter');
  assert.equal(effectivePlan({planType:'enterprise'},1000),'enterprise');
});
