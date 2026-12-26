import { ShipmentProviderCreationState, ShipmentStatus } from '../../generated/prisma/enums';

type ShipmentBeforeHandoff = {
  status: ShipmentStatus;
  providerCreationState: ShipmentProviderCreationState;
  shippedAt: Date | null;
  deliveredAt: Date | null;
};

export function canCancelShipmentBeforeHandoff(shipment: ShipmentBeforeHandoff) {
  return (
    !shipment.shippedAt &&
    !shipment.deliveredAt &&
    (shipment.status === ShipmentStatus.PENDING ||
      shipment.status === ShipmentStatus.READY ||
      shipment.status === ShipmentStatus.FAILED ||
      shipment.status === ShipmentStatus.CANCELLED) &&
    shipment.providerCreationState !== ShipmentProviderCreationState.IN_PROGRESS &&
    shipment.providerCreationState !== ShipmentProviderCreationState.UNKNOWN
  );
}
