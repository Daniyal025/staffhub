/// What people see the product called. Set at build time with
/// `--dart-define=PRODUCT_NAME=…`; "StaffHub" is only the internal name.
const String productName = String.fromEnvironment(
  'PRODUCT_NAME',
  defaultValue: 'StaffHub',
);
