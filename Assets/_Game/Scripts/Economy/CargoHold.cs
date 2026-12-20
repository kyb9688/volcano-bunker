using System;
using System.Collections.Generic;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.Economy
{
    public struct CargoSnapshot
    {
        public Dictionary<RawMaterialType, int> Raw;
        public List<ExosuitPartId> Parts;
    }

    /// <summary>
    /// 드론 적재함 모델 (원본 src/Data/Models/CargoHold.ts 1:1 매핑).
    /// 일반 원자재는 단위 무게 합이 MaxCapacity 안일 때만 적재되며, 파츠는 별도 슬롯으로 용량을 차지하지 않는다.
    /// </summary>
    public class CargoHold
    {
        private readonly GameEventBus _bus;
        private readonly Dictionary<RawMaterialType, int> _raw = new Dictionary<RawMaterialType, int>();
        private readonly List<ExosuitPartId> _parts = new List<ExosuitPartId>();
        private int _load;
        private int _capacity;

        public CargoHold(GameEventBus bus, int maxCapacity)
        {
            _bus = bus;
            _capacity = Math.Max(0, maxCapacity);
        }

        public int MaxCapacity => _capacity;
        public int CurrentLoad => _load;
        public int FreeSpace => Math.Max(0, _capacity - _load);
        public IReadOnlyList<ExosuitPartId> CarriedParts => _parts;

        public int AmountOf(RawMaterialType type)
        {
            return _raw.TryGetValue(type, out int v) ? v : 0;
        }

        public void SetMaxCapacity(int maxCapacity)
        {
            _capacity = Math.Max(0, maxCapacity);
            Publish();
        }

        public bool CanFit(int weight)
        {
            return _load + weight <= _capacity;
        }

        public int TryAddRaw(RawMaterialType type, int amount, int unitWeight = 1)
        {
            if (!type.IsBulkRawMaterial())
            {
                throw new InvalidOperationException("PetrifiedPart는 TryAddPart로 적재해야 합니다.");
            }
            if (amount <= 0) return 0;
            if (unitWeight <= 0) unitWeight = 1;

            int accepted = Math.Min(amount, FreeSpace / unitWeight);
            if (accepted <= 0) return 0;

            _raw[type] = AmountOf(type) + accepted;
            _load += accepted * unitWeight;
            Publish();
            return accepted;
        }

        public bool TryAddPart(ExosuitPartId partId)
        {
            if (_parts.Contains(partId)) return false;
            _parts.Add(partId);
            Publish();
            return true;
        }

        public CargoSnapshot Snapshot()
        {
            var rawCopy = new Dictionary<RawMaterialType, int>();
            foreach (var mat in GameEnumExtensions.BulkRawMaterials)
            {
                int amt = AmountOf(mat);
                if (amt > 0) rawCopy[mat] = amt;
            }
            return new CargoSnapshot
            {
                Raw = rawCopy,
                Parts = new List<ExosuitPartId>(_parts)
            };
        }

        public CargoSnapshot DrainAll()
        {
            var snap = Snapshot();
            _raw.Clear();
            _load = 0;
            _parts.Clear();
            Publish();
            return snap;
        }

        public void Announce()
        {
            Publish();
        }

        private void Publish()
        {
            _bus?.PublishCargoUpdated(new CargoUpdatedEvent
            {
                CurrentLoad = _load,
                MaxCapacity = _capacity
            });
        }
    }
}
